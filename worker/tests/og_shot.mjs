import { launch } from "./cdp.mjs";
const B = await launch(9335);
try { await B.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false }); await B.goto("file:///tmp/og/og.html", 1200); await B.shot("/tmp/og/og-new.png"); } finally { B.close(); }
