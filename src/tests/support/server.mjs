// The TEST start, used only by the test suites: the same server with the developer sign-in and the sample accounts switched on.
// It answers on this computer only, like the normal start. Never point a real site at this file.
import { start } from '../../server/start.js';
await start({ devAuth: true, samples: true });
