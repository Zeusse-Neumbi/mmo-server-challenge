//! UDP transport (see `tide::udp` for the wire format).
//!
//! One IO thread per port owns its socket's receive side (`rx`):
//! handshakes, acks, client messages, timeouts (`session`). A client
//! always talks to one port, so its session lives on one thread and
//! replies leave from the same port. Sending is inline in the fan-out
//! (`tx`): the worker that built a client's update packs it (`pack`)
//! into datagrams — reliable messages first, then the STATE snapshot —
//! and sends with `sendmmsg`/GSO from a thread-local batch. Reliable
//! messages are kept until the client acks them and resent every
//! `RESEND_TICKS` until then.
//!
//! Step 02 (Issue #4 PR1) split the former 751-line `udp.rs` and
//! removed the `--senders` async pool + global `RETURNED` mutex
//! (Phase 2.1): TX is always inline on the fan-out workers.

mod pack;
mod rx;
mod session;
mod tx;

pub use pack::{chunk_broadcast, Packer, StateOut};
pub use session::{start, Session, SessState};
pub use tx::{flush_workers, send_tick};
