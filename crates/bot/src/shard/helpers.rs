use super::*;

// ------------------------------------------------------------ helpers

pub(crate) fn random_name(rng: &mut SplitMix64) -> String {
    const A: &[&str] = &["Salty", "Swift", "Iron", "Neon", "Pixel", "Lucky", "Brave", "Quiet", "Rusty", "Stormy", "Sunny", "Velvet", "Zany", "Frosty"];
    const B: &[&str] = &["Sam", "Jo", "Ray", "Lee", "Kai", "Max", "Ana", "Bo", "Cy", "Eli", "Gus", "Ivy", "Lou", "Mo"];
    let a = A[rng.below(A.len() as u32) as usize];
    let b = B[rng.below(B.len() as u32) as usize];
    let n = rng.below(100);
    match rng.below(3) {
        0 => format!("{a}{b}"),
        1 => format!("{a}_{b}{n}"),
        _ => format!("{b}{n}"),
    }
}

/// A short or garbled core frame: name it and say what layout was expected.
pub(crate) fn short(p: &[u8], what: &str, layout: &str) -> String {
    let head: Vec<String> = p.iter().take(24).map(|b| format!("{b:02x}")).collect();
    format!("{what} payload is {} bytes and doesn't parse as {layout} (payload starts {})", p.len(), head.join(" "))
}

pub(crate) fn op_name(op: u8) -> String {
    let n = match op {
        S_WELCOME => "WELCOME",
        S_STATE => "STATE",
        S_LEAVE => "LEAVE",
        S_INFO => "INFO",
        S_RESULT => "RESULT",
        S_HOTSPOT => "HOTSPOT",
        S_TICK_END => "TICK_END",
        S_REJECT => "REJECT",
        _ => "an unknown core frame",
    };
    format!("{n} (0x{op:02x})")
}
