
import base64,os
os.chdir("/workspace/the-commons/worker/assets")
mime={"og.png":"image/png","apple-touch-icon.png":"image/png","icon-32.png":"image/png","icon-512.png":"image/png","favicon.ico":"image/x-icon"}
out=['// Generated brand assets (PIL): Open Graph card, icons, favicon. Served by the Worker.', 'export const ASSETS: Record<string, { type: string; b64: string }> = {']
for f,m in mime.items():
    out.append('  "/'+f+'": { type: "'+m+'", b64: "'+base64.b64encode(open(f,"rb").read()).decode()+'" },')
out.append('  "/og-image.png": { type: "image/png", b64: "'+base64.b64encode(open("og.png","rb").read()).decode()+'" },')
out.append('};')
svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0b1118"/><circle cx="16" cy="16" r="8" fill="none" stroke="#f5b942" stroke-width="2.6"/><circle cx="16" cy="8" r="2.4" fill="#ffd678"/><circle cx="22.9" cy="20" r="2.4" fill="#ffd678"/><circle cx="9.1" cy="20" r="2.4" fill="#ffd678"/><circle cx="16" cy="16" r="2.6" fill="#f5b942"/></svg>'
out.append("export const LOGO_SVG = " + repr(svg).replace("'", '"') + ";")
open("../src/assets.ts","w").write("\n".join(out)+"\n")
