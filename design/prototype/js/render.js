// Screen renderer table: returns the HTML for one device viewport.
import { renderS0, renderS1 } from './entry.js';
import { renderS2, renderS3, renderS5, renderS6, renderS7, renderS14 } from './world.js';
import { renderS4, renderS13, renderS15 } from './overlays.js';
import { renderS8 } from './qm.js';
import { renderS9 } from './logbook.js';
import { renderS10 } from './tidebook.js';
import { renderS11, renderS12 } from './radio.js';

export function renderDevice(device, st) {
  const { state, ui, tab } = st;
  switch (st.screen) {
    case 'S0': return renderS0(device, state);
    case 'S1': return renderS1(device, state, ui, ui.prefs);
    case 'S2': return renderS2(device, state, ui);
    case 'S3': return renderS3(device, state);
    case 'S4': return renderS4(device, state, ui);
    case 'S5': return renderS5(device, state);
    case 'S6': return renderS6(device, state, ui);
    case 'S7': return renderS7(device, state, ui);
    case 'S8': return renderS8(device, state, ui, tab);
    case 'S9': return renderS9(device, state, ui);
    case 'S10': return renderS10(device, state, ui);
    case 'S11': return renderS11(device, state, ui);
    case 'S12': return renderS12(device, state, ui, ui.prefs);
    case 'S13': return renderS13(device, state, ui);
    case 'S14': return renderS14(device, state, ui);
    case 'S15': return renderS15(device, state, ui);
    default: return renderS2(device, 'idle', ui);
  }
}
