//! Phase 2.6 perimeter distance kernels: non-FMA AVX2 (8-wide) /
//! AVX-512F (16-wide) squared-distance masks for the `PARTIAL_PERIMETER`
//! and `LEAVE_ONLY` (LEAVE_RING) cell scans in `cells.rs`.
//!
//! Bit-exactness contract: lanes compute `dx = x - cx` (sub), `dx*dx`
//! (mul), `dy*dy` (mul), sum (add), then `<= r2` — strictly no FMA
//! (`_mm256_fmadd_ps` / `_mm512_fmadd_ps` are never used), so IEEE-754
//! rounding matches scalar `dx*dx + dy*dy <= r2` lane-for-lane,
//! including exact-boundary (`== r2` → in) and NaN (→ out) cases.
//! `prev` masks additionally AND the `prev4_id == gid` equality.
//!
//! Dispatch is runtime (`is_x86_feature_detected!`, cached in a
//! `OnceLock`) and defaults to AVX2 on x86_64 even when AVX-512F is
//! present, avoiding 512-bit ZMM frequency downclocking that slows
//! kernel `sendmmsg`/softirq on the same core. Override with
//! `TIDE_SIMD=avx512|avx2|scalar` (case-insensitive, trimmed).
//! Any target builds and runs cleanly with an exact scalar fallback.
//! Callers only take the vector path when `level() > 0` and at least
//! one full vector remains in the cell.

use super::history::in_disc;
use std::sync::OnceLock;

/// SIMD level: 0 = scalar only, 1 = AVX2 (8 lanes), 2 = AVX-512F (16).
/// Defaults to AVX2 on x86_64 even when AVX-512F is available; set
/// `TIDE_SIMD=avx512|avx2|scalar` to override (case-insensitive, trimmed).
pub(super) fn level() -> u8 {
    static L: OnceLock<u8> = OnceLock::new();
    *L.get_or_init(detect)
}

/// Detect host ISA and resolve the effective level, honoring `TIDE_SIMD`.
fn detect() -> u8 {
    #[cfg(target_arch = "x86_64")]
    let (has_avx2, has_avx512f) = (
        std::is_x86_feature_detected!("avx2"),
        std::is_x86_feature_detected!("avx512f"),
    );
    #[cfg(not(target_arch = "x86_64"))]
    let (has_avx2, has_avx512f) = (false, false);
    resolve_level(std::env::var("TIDE_SIMD").ok().as_deref(), has_avx2, has_avx512f)
}

/// Pure level resolution: default is AVX2 when available (even if
/// AVX-512F is too), else scalar. `avx512` requests AVX-512F with
/// AVX2/scalar fallback; `avx2`/`scalar` constrain downward. Unknown
/// or unset values use the default.
fn resolve_level(env: Option<&str>, has_avx2: bool, has_avx512f: bool) -> u8 {
    let default = if has_avx2 { 1 } else { 0 };
    match env.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("avx512") => {
            if has_avx512f {
                2
            } else if has_avx2 {
                1
            } else {
                0
            }
        }
        Some("avx2") => {
            if has_avx2 {
                1
            } else {
                0
            }
        }
        Some("scalar") => 0,
        _ => default,
    }
}

fn min_len(lens: &[usize]) -> usize {
    lens.iter().copied().min().unwrap_or(0)
}

/// Scalar fallback for `masks_both` over up to 8 lanes.
fn masks_scalar(px: &[f32], py: &[f32], p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], vx: f32, vy: f32, pvx: f32, pvy: f32, r2: f32) -> (usize, u32, u32) {
    let n = min_len(&[px.len(), py.len(), p4x.len(), p4y.len(), p4id.len(), gid.len()]).min(8);
    let (mut mn, mut mp) = (0u32, 0u32);
    for i in 0..n {
        if in_disc(px[i], py[i], vx, vy, r2) {
            mn |= 1 << i;
        }
        if p4id[i] == gid[i] && in_disc(p4x[i], p4y[i], pvx, pvy, r2) {
            mp |= 1 << i;
        }
    }
    (n, mn, mp)
}

/// Scalar fallback for `mask_prev` over up to 8 lanes.
fn mask_prev_scalar(p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], pvx: f32, pvy: f32, r2: f32) -> (usize, u32) {
    let n = min_len(&[p4x.len(), p4y.len(), p4id.len(), gid.len()]).min(8);
    let mut mp = 0u32;
    for i in 0..n {
        if p4id[i] == gid[i] && in_disc(p4x[i], p4y[i], pvx, pvy, r2) {
            mp |= 1 << i;
        }
    }
    (n, mp)
}

/// First-lane masks `(n, now_mask, prev_mask)` for the leading lanes
/// of the given equal-length slices (`16` on AVX-512F, `8` on AVX2,
/// `<=8` scalar). `prev_mask` includes the `prev4_id == gid` test.
pub(super) fn masks_both(
    px: &[f32],
    py: &[f32],
    p4x: &[f32],
    p4y: &[f32],
    p4id: &[u32],
    gid: &[u32],
    vx: f32,
    vy: f32,
    pvx: f32,
    pvy: f32,
    r2: f32,
) -> (usize, u32, u32) {
    #[cfg(target_arch = "x86_64")]
    {
        // AVX2 serves 8..16-lane tails on AVX-512 hosts too.
        if level() == 2 && px.len() >= 16 {
            let (a, b) = unsafe { masks_avx512(px, py, p4x, p4y, p4id, gid, vx, vy, pvx, pvy, r2) };
            return (16, a, b);
        }
        if level() >= 1 && px.len() >= 8 {
            let (a, b) = unsafe { masks_avx2(px, py, p4x, p4y, p4id, gid, vx, vy, pvx, pvy, r2) };
            return (8, a, b);
        }
    }
    masks_scalar(px, py, p4x, p4y, p4id, gid, vx, vy, pvx, pvy, r2)
}

/// Prev-only mask `(n, prev_mask)` for LEAVE_RING cells (same lane
/// count and bit-exactness contract as `masks_both`).
pub(super) fn mask_prev(p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], pvx: f32, pvy: f32, r2: f32) -> (usize, u32) {
    #[cfg(target_arch = "x86_64")]
    {
        if level() == 2 && p4x.len() >= 16 {
            return (16, unsafe { mask_prev_avx512(p4x, p4y, p4id, gid, pvx, pvy, r2) });
        }
        if level() >= 1 && p4x.len() >= 8 {
            return (8, unsafe { mask_prev_avx2(p4x, p4y, p4id, gid, pvx, pvy, r2) });
        }
    }
    mask_prev_scalar(p4x, p4y, p4id, gid, pvx, pvy, r2)
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn masks_avx2(px: &[f32], py: &[f32], p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], vx: f32, vy: f32, pvx: f32, pvy: f32, r2: f32) -> (u32, u32) {
    use std::arch::x86_64::*;
    // SAFETY (caller + dispatch): target has AVX2; slices have >= 8 lanes.
    unsafe {
        let disc = |x: &[f32], y: &[f32], cx: f32, cy: f32| {
            let dx = _mm256_sub_ps(_mm256_loadu_ps(x.as_ptr()), _mm256_set1_ps(cx));
            let dy = _mm256_sub_ps(_mm256_loadu_ps(y.as_ptr()), _mm256_set1_ps(cy));
            let d2 = _mm256_add_ps(_mm256_mul_ps(dx, dx), _mm256_mul_ps(dy, dy));
            _mm256_movemask_ps(_mm256_cmp_ps(d2, _mm256_set1_ps(r2), _CMP_LE_OQ)) as u32
        };
        let now = disc(px, py, vx, vy);
        let mut prev = disc(p4x, p4y, pvx, pvy);
        let eq = _mm256_cmpeq_epi32(_mm256_loadu_si256(p4id.as_ptr() as *const __m256i), _mm256_loadu_si256(gid.as_ptr() as *const __m256i));
        prev &= _mm256_movemask_ps(_mm256_castsi256_ps(eq)) as u32;
        (now, prev)
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn mask_prev_avx2(p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], pvx: f32, pvy: f32, r2: f32) -> u32 {
    use std::arch::x86_64::*;
    // SAFETY (caller + dispatch): target has AVX2; slices have >= 8 lanes.
    unsafe {
        let dx = _mm256_sub_ps(_mm256_loadu_ps(p4x.as_ptr()), _mm256_set1_ps(pvx));
        let dy = _mm256_sub_ps(_mm256_loadu_ps(p4y.as_ptr()), _mm256_set1_ps(pvy));
        let d2 = _mm256_add_ps(_mm256_mul_ps(dx, dx), _mm256_mul_ps(dy, dy));
        let mut prev = _mm256_movemask_ps(_mm256_cmp_ps(d2, _mm256_set1_ps(r2), _CMP_LE_OQ)) as u32;
        let eq = _mm256_cmpeq_epi32(_mm256_loadu_si256(p4id.as_ptr() as *const __m256i), _mm256_loadu_si256(gid.as_ptr() as *const __m256i));
        prev &= _mm256_movemask_ps(_mm256_castsi256_ps(eq)) as u32;
        prev
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx512f")]
unsafe fn masks_avx512(px: &[f32], py: &[f32], p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], vx: f32, vy: f32, pvx: f32, pvy: f32, r2: f32) -> (u32, u32) {
    use std::arch::x86_64::*;
    // SAFETY (caller + dispatch): target has AVX512F; slices have >= 16 lanes.
    unsafe {
        let disc = |x: &[f32], y: &[f32], cx: f32, cy: f32| -> u32 {
            let dx = _mm512_sub_ps(_mm512_loadu_ps(x.as_ptr()), _mm512_set1_ps(cx));
            let dy = _mm512_sub_ps(_mm512_loadu_ps(y.as_ptr()), _mm512_set1_ps(cy));
            let d2 = _mm512_add_ps(_mm512_mul_ps(dx, dx), _mm512_mul_ps(dy, dy));
            _mm512_cmp_ps_mask(d2, _mm512_set1_ps(r2), _CMP_LE_OQ) as u32
        };
        let now = disc(px, py, vx, vy);
        let mut prev = disc(p4x, p4y, pvx, pvy);
        let eq = _mm512_cmpeq_epi32_mask(_mm512_loadu_si512(p4id.as_ptr() as *const _), _mm512_loadu_si512(gid.as_ptr() as *const _));
        prev &= eq as u32;
        (now, prev)
    }
}

#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx512f")]
unsafe fn mask_prev_avx512(p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], pvx: f32, pvy: f32, r2: f32) -> u32 {
    use std::arch::x86_64::*;
    // SAFETY (caller + dispatch): target has AVX512F; slices have >= 16 lanes.
    unsafe {
        let dx = _mm512_sub_ps(_mm512_loadu_ps(p4x.as_ptr()), _mm512_set1_ps(pvx));
        let dy = _mm512_sub_ps(_mm512_loadu_ps(p4y.as_ptr()), _mm512_set1_ps(pvy));
        let d2 = _mm512_add_ps(_mm512_mul_ps(dx, dx), _mm512_mul_ps(dy, dy));
        let mut prev = _mm512_cmp_ps_mask(d2, _mm512_set1_ps(r2), _CMP_LE_OQ) as u32;
        let eq = _mm512_cmpeq_epi32_mask(_mm512_loadu_si512(p4id.as_ptr() as *const _), _mm512_loadu_si512(gid.as_ptr() as *const _));
        prev &= eq as u32;
        prev
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn expected(px: &[f32], py: &[f32], p4x: &[f32], p4y: &[f32], p4id: &[u32], gid: &[u32], vx: f32, vy: f32, pvx: f32, pvy: f32, r2: f32, n: usize) -> (u32, u32) {
        let (mut mn, mut mp) = (0u32, 0u32);
        for i in 0..n {
            let dx = px[i] - vx;
            let dy = py[i] - vy;
            if dx * dx + dy * dy <= r2 {
                mn |= 1 << i;
            }
            let dx = p4x[i] - pvx;
            let dy = p4y[i] - pvy;
            if p4id[i] == gid[i] && dx * dx + dy * dy <= r2 {
                mp |= 1 << i;
            }
        }
        (mn, mp)
    }

    fn fixture() -> ([f32; 16], [f32; 16], [f32; 16], [f32; 16], [u32; 16], [u32; 16]) {
        let (vx, vy) = (1000.0f32, 2000.0f32);
        let (mut px, mut py, mut p4x, mut p4y) = ([0.0f32; 16], [0.0f32; 16], [0.0f32; 16], [0.0f32; 16]);
        let (mut p4id, mut gid) = ([0u32; 16], [0u32; 16]);
        for i in 0..16 {
            let dx = ((i * 37 % 301) as f32) - 150.0;
            let dy = ((i * 53 % 301) as f32) - 150.0;
            px[i] = vx + dx;
            py[i] = vy + dy;
            p4x[i] = vx + dy;
            p4y[i] = vy - dx;
            gid[i] = 100 + i as u32;
            p4id[i] = gid[i];
        }
        // lane 0: exact boundary now (150, 0) and prev inside
        px[0] = vx + 150.0;
        py[0] = vy;
        // lane 1: just outside now, prev exact-Zero distance but id mismatch
        px[1] = vx + 151.0;
        py[1] = vy;
        p4x[1] = vx;
        p4y[1] = vy;
        p4id[1] = gid[1] + 500;
        // lane 2: diagonal in (106,106); lane 3: diagonal out (107,107)
        px[2] = vx + 106.0;
        py[2] = vy + 106.0;
        px[3] = vx + 107.0;
        py[3] = vy + 107.0;
        // lane 4: NaN now; prev inside far corner (150,150 is out)
        px[4] = f32::NAN;
        p4x[4] = vx + 150.0;
        p4y[4] = vy + 150.0;
        // lane 5: center now, prev far out
        px[5] = vx;
        py[5] = vy;
        p4x[5] = vx + 900.0;
        p4y[5] = vy;
        (px, py, p4x, p4y, p4id, gid)
    }

    #[test]
    fn masks_bit_identical_to_scalar() {
        let (px, py, p4x, p4y, p4id, gid) = fixture();
        let (vx, vy, pvx, pvy, r2) = (1000.0f32, 2000.0f32, 1030.0f32, 1970.0f32, 150.0f32 * 150.0);
        let (n, mn, mp) = masks_both(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2);
        assert!(matches!(level(), 0 | 1 | 2));
        assert!(n == 8 || n == 16, "vector chunk must be full-width, got n={n}");
        let (em_n, em_p) = expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, n);
        assert_eq!((mn, mp), (em_n, em_p), "dispatch masks diverge from scalar at n={n}");
        let (np, mp2) = mask_prev(&p4x, &p4y, &p4id, &gid, pvx, pvy, r2);
        assert_eq!(np, n);
        assert_eq!(mp2, em_p, "prev-only mask diverges from scalar");
        // Scalar fallback itself must agree on the first 8 lanes.
        let (ns, sn, sp) = masks_scalar(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2);
        let (e8n, e8p) = expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, ns);
        assert_eq!((sn, sp), (e8n, e8p));
    }

    #[test]
    fn resolve_level_table() {
        let cases: &[(Option<&str>, bool, bool, u8)] = &[
            (None, true, true, 1),
            (None, true, false, 1),
            (None, false, true, 0),
            (None, false, false, 0),
            (Some("avx512"), true, true, 2),
            (Some("avx512"), true, false, 1),
            (Some("avx512"), false, false, 0),
            (Some("avx2"), true, true, 1),
            (Some("avx2"), false, true, 0),
            (Some("scalar"), true, true, 0),
            (Some("unknown"), true, true, 1),
            (Some(""), true, true, 1),
            (Some("  AVX512  "), true, true, 2),
            (Some(" Avx2\t"), true, true, 1),
            (Some(" ScAlAr "), true, true, 0),
            (Some("AVX512"), true, false, 1),
            (Some("avx2 "), false, true, 0),
            (Some("garbage"), false, false, 0),
        ];
        for &(env, avx2, avx512, want) in cases {
            assert_eq!(
                resolve_level(env, avx2, avx512),
                want,
                "env={env:?} avx2={avx2} avx512={avx512}"
            );
        }
    }

    #[cfg(target_arch = "x86_64")]
    #[test]
    fn avx2_matches_scalar_on_boundaries_fma_and_nan() {
        if !std::is_x86_feature_detected!("avx2") {
            return;
        }
        let check = |px: [f32; 8],
                     py: [f32; 8],
                     p4x: [f32; 8],
                     p4y: [f32; 8],
                     p4id: [u32; 8],
                     gid: [u32; 8],
                     vx: f32,
                     vy: f32,
                     pvx: f32,
                     pvy: f32,
                     r2: f32| {
            let (mn, mp) = unsafe {
                masks_avx2(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2)
            };
            let (n, sn, sp) =
                masks_scalar(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2);
            assert_eq!(n, 8);
            assert_eq!((mn, mp), (sn, sp), "masks_avx2 != masks_scalar");
            let mp1 = unsafe { mask_prev_avx2(&p4x, &p4y, &p4id, &gid, pvx, pvy, r2) };
            let (np, sp1) = mask_prev_scalar(&p4x, &p4y, &p4id, &gid, pvx, pvy, r2);
            assert_eq!(np, 8);
            assert_eq!(mp1, sp1, "mask_prev_avx2 != mask_prev_scalar");
        };

        // Exact circle boundary r2 = 150^2 with integer offsets: lanes 0/1
        // and below are exact `== r2` (in), the rest straddle it (out).
        let p4id = [1, 1, 1, 1, 1, 1, 1, 1];
        let gid = [1, 1, 2, 1, 1, 1, 1, 1];
        let (vx, vy) = (1000.0f32, 2000.0f32);
        let boundary = 22500.0f32;
        check(
            [1150.0, 1090.0, 1000.0, 1151.0, 1120.0, 1000.0, 1149.0, 1150.0],
            [2000.0, 2120.0, 2150.0, 2000.0, 2090.0, 2150.5, 2000.0, 2001.0],
            [1150.0, 1000.0, 1120.0, 1151.0, 1000.0, 1090.0, 1150.0, 1000.0],
            [2000.0, 2000.0, 2090.0, 2001.0, 2150.0, 2120.0, 2001.0, 2150.0],
            p4id,
            gid,
            vx,
            vy,
            1150.0,
            2000.0,
            boundary,
        );

        // FMA-sensitive pair: non-FMA dx*dx + dy*dy rounds above r2 while a
        // fused multiply-add would land on r2. Non-FMA AVX2 must match scalar.
        let (pfx, pfy) = (1000.1f32, 2000.3f32);
        let fr2 = 10238.900390625f32;
        check(
            [
                1101.0385,
                pfx,
                pfx + 100.0,
                pfx,
                f32::NAN,
                pfx - 10.5,
                pfx + 1.0000001,
                pfx + 101.0,
            ],
            [
                1993.206,
                pfy,
                pfy - 7.094,
                pfy - 150.0,
                pfy,
                pfy + 3.25,
                pfy + 2.0000002,
                pfy + 0.001,
            ],
            [
                pfx + 50.0,
                pfx,
                pfx + 99.0,
                f32::NAN,
                pfx,
                pfx + 2.0,
                pfx + 100.0,
                pfx - 5.0,
            ],
            [
                pfy,
                pfy - 50.0,
                pfy - 2.0,
                pfy,
                pfy,
                pfy + 0.5,
                pfy - 10.0,
                pfy,
            ],
            p4id,
            gid,
            pfx,
            pfy,
            pfx + 50.0,
            pfy - 50.0,
            fr2,
        );

        // NaN coordinates must always compare out in both paths.
        check(
            [f32::NAN, 1150.0, 1000.0, 1090.0, 1150.0, 1000.0, 1120.0, f32::NAN],
            [2000.0, f32::NAN, 2000.0, 2120.0, 2000.0, 2000.0, 2090.0, 2000.0],
            [f32::NAN, 1150.0, 1000.0, 1090.0, 1000.0, 1000.0, 1120.0, f32::NAN],
            [2000.0, f32::NAN, 2000.0, 2120.0, 2000.0, 2000.0, 2090.0, 2000.0],
            p4id,
            gid,
            1000.0,
            2000.0,
            1000.0,
            2000.0,
            boundary,
        );
    }

    #[cfg(target_arch = "x86_64")]
    #[test]
    fn intrinsics_bit_identical_to_scalar() {
        let (px, py, p4x, p4y, p4id, gid) = fixture();
        let (vx, vy, pvx, pvy, r2) = (1000.0f32, 2000.0f32, 1030.0f32, 1970.0f32, 150.0f32 * 150.0);
        if std::is_x86_feature_detected!("avx2") {
            let (mn, mp) = unsafe { masks_avx2(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2) };
            assert_eq!((mn, mp), expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, 8), "AVX2 masks diverge");
            let mp1 = unsafe { mask_prev_avx2(&p4x, &p4y, &p4id, &gid, pvx, pvy, r2) };
            assert_eq!(mp1, expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, 8).1);
        }
        if std::is_x86_feature_detected!("avx512f") {
            let (mn, mp) = unsafe { masks_avx512(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2) };
            assert_eq!((mn, mp), expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, 16), "AVX-512 masks diverge");
            let mp1 = unsafe { mask_prev_avx512(&p4x, &p4y, &p4id, &gid, pvx, pvy, r2) };
            assert_eq!(mp1, expected(&px, &py, &p4x, &p4y, &p4id, &gid, vx, vy, pvx, pvy, r2, 16).1);
        }
    }
}
