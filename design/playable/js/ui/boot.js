// S0 Loading — a short Bureau docket while fonts and data arrive.
export function renderBoot() {
  return `<div class="scene scene--load boot-scene" data-device="phone" role="status" aria-live="polite">
    <div class="load-shade" aria-hidden="true"></div>
    <div class="load-col">
      <div class="load-pres kicker">Openwater presents</div>
      <div class="load-word">Tides<br>of Titans</div>
      <div class="load-rule" aria-hidden="true"></div>
      <div class="load-stage">Charting the reefs…</div>
      <div class="load-bar" aria-hidden="true"><i style="width:64%"></i></div>
      <div class="load-note">Sessions live in memory — refreshing starts a fresh watch.</div>
    </div>
    <div class="load-foot">Bureau of Titanology · Station One, Coral Keys · The Sixteen Reefs, 1956</div>
  </div>`;
}
