//! WebSocket <-> game server bridge, plus a static file server for the browser
//! client. Runs on its own machine in official runs (never on the server box).
//! Browsers can't speak raw TCP or UDP, so the browser always sends and gets
//! the plain frame stream over a WebSocket:
//!
//! - TCP server: bytes are forwarded as they are.
//! - UDP server (the default; `--transport tcp` for a TCP server): the bridge is the UDP client
//!   (`tide::udp::ClientConn`) and turns datagrams back into the frame stream.
//!
//!   TIDE_SERVER=127.0.0.1:7100 tide-bridge --listen 0.0.0.0:8080 --web web --data data [--transport tcp]
//!
//! `--web` is served at `/` (your client's index.html and assets), `--data` at
//! `/data/`, and the game connection is the WebSocket at `/ws` on the same host.

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use std::path::Path;
use std::sync::Arc;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tower_http::services::{ServeDir, ServeFile};
use tower_http::set_header::SetResponseHeaderLayer;

struct Cli {
    listen: String,
    web: String,
    data: String,
    transport: String,
    playable: Option<String>,
}

fn take_value(flag: &str, args: &mut impl Iterator<Item = String>) -> Result<String, String> {
    match args.next() {
        Some(v) if !v.is_empty() && !v.starts_with('-') => Ok(v),
        Some(v) => Err(format!("{flag} expects a value, got {v:?}")),
        None => Err(format!("{flag} requires a value")),
    }
}

fn parse_cli(args: impl IntoIterator<Item = String>) -> Result<Cli, String> {
    let mut args = args.into_iter();
    let mut cli = Cli {
        listen: "0.0.0.0:8080".into(),
        web: "web".into(),
        data: "data".into(),
        transport: "udp".into(),
        playable: None,
    };
    while let Some(flag) = args.next() {
        match flag.as_str() {
            "--listen" => cli.listen = take_value(&flag, &mut args)?,
            "--web" => cli.web = take_value(&flag, &mut args)?,
            "--data" => cli.data = take_value(&flag, &mut args)?,
            "--transport" => {
                let v = take_value(&flag, &mut args)?;
                if v != "udp" && v != "tcp" {
                    return Err(format!("--transport must be udp or tcp, got {v:?}"));
                }
                cli.transport = v;
            }
            "--playable" => cli.playable = Some(take_value(&flag, &mut args)?),
            other => return Err(format!("unknown argument: {other}")),
        }
    }
    if let Some(dir) = &cli.playable {
        let path = Path::new(dir);
        if !path.is_dir() {
            return Err(format!("--playable is not a directory: {dir}"));
        }
        if !path.join("..").join("tokens.css").is_file() {
            return Err(format!("--playable needs sibling tokens.css: {dir}"));
        }
    }
    Ok(cli)
}

#[derive(Clone)]
struct BridgeState {
    server: Arc<String>,
    transport: String,
}

fn build_router(server: Arc<String>, web: String, data: String, playable: Option<String>, transport: String) -> Router {
    let mut router = Router::new()
        .route("/ws", get(ws))
        .nest_service("/data", ServeDir::new(data));
    if let Some(dir) = playable {
        let tokens = Path::new(&dir).join("..").join("tokens.css");
        router = router
            .nest_service("/playable", ServeDir::new(&dir))
            .route_service("/tokens.css", ServeFile::new(tokens))
            .layer(middleware::from_fn(redirect_playable));
    }
    router
        .fallback_service(ServeDir::new(web))
        .with_state(BridgeState { server, transport })
        // the client changes often; always revalidate so a reload picks it up
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL, HeaderValue::from_static("no-cache")))
}

async fn redirect_playable(req: Request, next: Next) -> Response {
    if req.uri().path() == "/playable" {
        let target = match req.uri().query() {
            Some(q) if !q.is_empty() => format!("/playable/?{q}"),
            _ => "/playable/".to_string(),
        };
        let location = HeaderValue::from_str(&target).unwrap_or_else(|_| HeaderValue::from_static("/playable/"));
        let mut res = StatusCode::PERMANENT_REDIRECT.into_response();
        res.headers_mut().insert(header::LOCATION, location);
        return res;
    }
    next.run(req).await
}

#[tokio::main]
async fn main() {
    let cli = match parse_cli(std::env::args().skip(1)) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("bridge: {e}");
            std::process::exit(2);
        }
    };
    let server = Arc::new(std::env::var("TIDE_SERVER").unwrap_or_else(|_| "127.0.0.1:7100".into()));
    let listen = cli.listen;
    let has_playable = cli.playable.is_some();
    let app = build_router(server.clone(), cli.web, cli.data, cli.playable, cli.transport);
    let l = tokio::net::TcpListener::bind(&listen).await.expect("bind");
    eprintln!("bridge: http://{listen}  ->  game server {server}");
    if has_playable {
        eprintln!("playable: http://{listen}/playable/");
    }
    axum::serve(l, app).await.unwrap();
}

async fn ws(up: WebSocketUpgrade, State(state): State<BridgeState>) -> impl IntoResponse {
    if state.transport == "udp" {
        up.on_upgrade(move |sock| pipe_udp(sock, state.server))
    } else {
        up.on_upgrade(move |sock| pipe(sock, state.server))
    }
}

/// Max reliable frames queued before/independent of the UDP handshake
/// completing (an unauthenticated client must not grow this unboundedly).
const MAX_PENDING_FRAMES: usize = 64;
/// Max pending + unacked bytes retained for one browser client.
const MAX_PENDING_BYTES: usize = 64 * 1024;
/// Close the WS if the UDP handshake has not completed within this.
const HANDSHAKE_DEADLINE: std::time::Duration = std::time::Duration::from_secs(10);
/// Close the WS if no UDP datagram arrives within this (server restart,
/// lost BYE): the browser then reconnects cleanly on a fresh session.
const RX_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

fn pending_over_limit(open: bool, queued_frames: usize, pending_bytes: usize) -> bool {
    pending_bytes > MAX_PENDING_BYTES || (!open && queued_frames > MAX_PENDING_FRAMES)
}
fn handshake_expired(open: bool, started: std::time::Instant, now: std::time::Instant) -> bool {
    !open && now.duration_since(started) >= HANDSHAKE_DEADLINE
}
fn rx_timed_out(last_rx: Option<std::time::Instant>, now: std::time::Instant) -> bool {
    last_rx.is_some_and(|t| now.duration_since(t) >= RX_TIMEOUT)
}

async fn pipe_udp(mut sock: WebSocket, server: Arc<String>) {
    use std::time::{Duration, Instant};
    use tide::udp::ClientConn;
    let Ok(addr) = tokio::net::lookup_host(server.as_str()).await.map(|mut a| a.next()) else { return };
    let Some(addr) = addr else { return };
    let Ok(udp) = tokio::net::UdpSocket::bind(if addr.is_ipv4() { "0.0.0.0:0" } else { "[::]:0" }).await else { return };
    if udp.connect(addr).await.is_err() {
        return;
    }
    let mut conn = ClientConn::new(rand_nonce());
    let mut pending: Vec<u8> = Vec::new(); // browser bytes not yet a whole frame
    let mut tick = tokio::time::interval(Duration::from_millis(10));
    let mut buf = vec![0u8; 65536];
    let mut stream = Vec::new();
    let started = Instant::now();
    let mut last_rx: Option<Instant> = None;
    loop {
        let mut out: Vec<Vec<u8>> = Vec::new();
        tokio::select! {
            m = sock.recv() => match m {
                Some(Ok(Message::Binary(b))) => {
                    if pending.len() + b.len() > MAX_PENDING_BYTES {
                        break;
                    }
                    pending.extend_from_slice(&b);
                    let Ok(used) = tide::proto::for_each_frame(&pending, |_, _| true) else { return };
                    // Exact frame count in the complete prefix, checked
                    // before queueing so the pre-handshake cap is real.
                    let mut new_frames = 0usize;
                    let _ = tide::proto::for_each_frame(&pending[..used], |_, _| { new_frames += 1; true });
                    if pending_over_limit(conn.is_open(), conn.queued_frames() + new_frames, pending.len() + conn.unacked()) {
                        break;
                    }
                    conn.queue(&pending[..used]);
                    pending.drain(..used);
                    if pending_over_limit(conn.is_open(), conn.queued_frames(), pending.len() + conn.unacked()) {
                        break;
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
            r = udp.recv(&mut buf) => {
                let Ok(n) = r else { break }; // dead session: let the browser reconnect
                last_rx = Some(Instant::now());
                if !conn.on_datagram(&buf[..n], &mut stream) {
                    break;
                }
                if !stream.is_empty() {
                    // Bound the send so a peer that stops reading cannot
                    // stall the loop past the receive/handshake deadlines.
                    let msg = Message::Binary(std::mem::take(&mut stream).into());
                    match tokio::time::timeout(Duration::from_secs(5), sock.send(msg)).await {
                        Ok(Ok(())) => {}
                        _ => break,
                    }
                }
            },
            _ = tick.tick() => {},
        }
        let now = Instant::now();
        if handshake_expired(conn.is_open(), started, now) || rx_timed_out(last_rx, now) {
            break;
        }
        conn.poll(now, |d| out.push(d.to_vec()));
        for d in out {
            let _ = udp.send(&d).await;
        }
    }
    let mut out = Vec::new();
    conn.bye(|d| out.push(d.to_vec()));
    for d in out {
        let _ = udp.send(&d).await;
    }
}

fn rand_nonce() -> u64 {
    use std::hash::{BuildHasher, Hasher};
    let mut h = std::collections::hash_map::RandomState::new().build_hasher();
    h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    h.finish()
}

async fn pipe(sock: WebSocket, server: Arc<String>) {
    let Ok(tcp) = TcpStream::connect(server.as_str()).await else { return };
    let _ = tcp.set_nodelay(true);
    let (mut tr, mut tw) = tcp.into_split();
    let (mut ws_tx, mut ws_rx) = sock.split();
    let up = async move {
        while let Some(Ok(m)) = ws_rx.next().await {
            match m {
                Message::Binary(b) => {
                    if tw.write_all(&b).await.is_err() {
                        break;
                    }
                }
                Message::Close(_) => break,
                _ => {}
            }
        }
    };
    let down = async move {
        let mut buf = vec![0u8; 64 * 1024];
        loop {
            match tr.read(&mut buf).await {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    if ws_tx.send(Message::Binary(buf[..n].to_vec().into())).await.is_err() {
                        break;
                    }
                }
            }
        }
    };
    tokio::select! { _ = up => {}, _ = down => {} }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn pre_handshake_queue_is_bounded() {
        assert!(pending_over_limit(false, MAX_PENDING_FRAMES + 1, 0));
        assert!(!pending_over_limit(false, MAX_PENDING_FRAMES, 0));
        // Byte cap applies even once open.
        assert!(pending_over_limit(true, 0, MAX_PENDING_BYTES + 1));
        assert!(!pending_over_limit(true, 500, 1024));
    }

    #[test]
    fn handshake_and_receive_deadlines_fire() {
        let t0 = Instant::now();
        assert!(!handshake_expired(false, t0, t0 + Duration::from_secs(9)));
        assert!(handshake_expired(false, t0, t0 + HANDSHAKE_DEADLINE));
        assert!(!handshake_expired(true, t0, t0 + Duration::from_secs(60)));
        assert!(!rx_timed_out(None, t0 + Duration::from_secs(60)));
        assert!(!rx_timed_out(Some(t0), t0 + Duration::from_secs(9)));
        assert!(rx_timed_out(Some(t0), t0 + RX_TIMEOUT));
    }

    fn repo_path(rel: &str) -> String {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").join(rel).to_string_lossy().into_owned()
    }

    async fn start_server(router: Router) -> (std::net::SocketAddr, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.expect("bind");
        let addr = listener.local_addr().expect("addr");
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (addr, handle)
    }

    struct HttpResponse { status: u16, head: String, body: String }
    impl HttpResponse {
        fn header(&self, name: &str) -> Option<String> {
            self.head.lines().find_map(|line| {
                let (key, value) = line.split_once(':')?;
                key.trim().eq_ignore_ascii_case(name).then(|| value.trim().to_string())
            })
        }
    }

    async fn get(addr: std::net::SocketAddr, path: &str) -> HttpResponse {
        let mut stream = TcpStream::connect(addr).await.expect("connect");
        let req = format!("GET {path} HTTP/1.1\r\nHost: {addr}\r\nConnection: close\r\n\r\n");
        stream.write_all(req.as_bytes()).await.expect("write");
        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.expect("read");
        let text = String::from_utf8_lossy(&buf).into_owned();
        let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
        let status = head.lines().next().and_then(|l| l.split_whitespace().nth(1)).and_then(|s| s.parse().ok()).unwrap_or(0);
        HttpResponse { status, head: head.to_string(), body: body.to_string() }
    }

    #[tokio::test]
    async fn playable_routes_serve_assets_tokens_and_redirect() {
        let router = build_router(
            Arc::new("127.0.0.1:1".into()),
            repo_path("web"),
            repo_path("data"),
            Some(repo_path("design/playable")),
            "udp".into(),
        );
        let (addr, handle) = start_server(router).await;
        for path in [
            "/playable/",
            "/tokens.css",
            "/playable/css/base.css",
            "/playable/fonts/ps-ijwRs572Xtc6ZYQws9YVwnNGfJ4.woff2",
            "/playable/data/gameplay.json",
            "/data/core.json",
            "/",
        ] {
            let r = get(addr, path).await;
            assert_eq!(r.status, 200, "GET {path}");
            assert_eq!(r.header("cache-control").as_deref(), Some("no-cache"), "Cache-Control on {path}");
        }
        let index = get(addr, "/playable/").await;
        assert!(index.body.contains("Openwater: Tides of Titans") && index.body.contains("./js/main.js"), "playable index body");
        let css = get(addr, "/tokens.css").await;
        assert!(!css.body.trim().is_empty());
        assert_eq!(css.body, std::fs::read_to_string(repo_path("design/tokens.css")).unwrap(), "tokens.css matches design/tokens.css");
        let data = get(addr, "/playable/data/gameplay.json").await;
        assert_eq!(data.body, tide::titans::data::GAMEPLAY_JSON, "served gameplay JSON matches canonical parsed data");
        let _ = tide::titans::data::titans_data();
        for (path, location) in [
            ("/playable", "/playable/"),
            ("/playable?local=1", "/playable/?local=1"),
            ("/playable?server=ws://127.0.0.1:9999/ws", "/playable/?server=ws://127.0.0.1:9999/ws"),
        ] {
            let r = get(addr, path).await;
            assert_eq!(r.status, 308, "GET {path} status");
            assert_eq!(r.header("location").as_deref(), Some(location), "GET {path} Location");
            assert_eq!(r.header("cache-control").as_deref(), Some("no-cache"), "redirect Cache-Control on {path}");
        }
        for path in ["/playable/../tokens.css", "/playable/%2e%2e/tokens.css"] {
            assert_ne!(get(addr, path).await.status, 200, "traversal blocked: {path}");
        }
        handle.abort();
    }

    #[tokio::test]
    async fn legacy_routes_unchanged_without_playable() {
        let router = build_router(
            Arc::new("127.0.0.1:1".into()),
            repo_path("web"),
            repo_path("data"),
            None,
            "udp".into(),
        );
        let (addr, handle) = start_server(router).await;
        for path in ["/", "/data/core.json"] {
            assert_eq!(get(addr, path).await.status, 200, "GET {path}");
        }
        for path in ["/playable/", "/tokens.css"] {
            assert_eq!(get(addr, path).await.status, 404, "GET {path} without --playable");
        }
        handle.abort();
    }

    #[test]
    fn cli_parse_validates_flags_and_playable_dir() {
        let parse = |args: &[&str]| parse_cli(args.iter().map(|s| s.to_string()));
        assert!(parse(&["--playable"]).is_err());
        assert!(parse(&["--playable", "--listen", "127.0.0.1:9000"]).is_err());
        assert!(parse(&["--playable", ""]).is_err());
        assert!(parse(&["--transport", "http"]).is_err());
        assert!(parse(&["--transport"]).is_err());
        assert!(parse(&["--playable", "does/not/exist"]).is_err());
        assert!(parse(&["--playable", "data"]).is_err());
        let dir = repo_path("design/playable");
        let cli = parse(&["--listen", "127.0.0.1:9000", "--transport", "tcp", "--playable", &dir]).unwrap();
        assert_eq!((cli.listen.as_str(), cli.transport.as_str()), ("127.0.0.1:9000", "tcp"));
        assert_eq!(cli.playable.as_deref(), Some(dir.as_str()));
        let defaults = parse(&[]).unwrap();
        assert_eq!((defaults.listen.as_str(), defaults.transport.as_str(), defaults.playable), ("0.0.0.0:8080", "udp", None));
    }
}
