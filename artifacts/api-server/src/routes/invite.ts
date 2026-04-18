import { Router, type IRouter } from "express";

import { buildDeepJoinLink } from "../lib/email";

const router: IRouter = Router();

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeJsString(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\r/g, "")
    .replace(/\n/g, "\\n")
    .replace(/</g, "\\u003c");
}

router.get("/invite", (req, res) => {
  const codeRaw = req.query["code"];
  const nameRaw = req.query["name"];
  const code =
    typeof codeRaw === "string" ? codeRaw.trim().slice(0, 64) : "";
  const memberName =
    typeof nameRaw === "string" ? nameRaw.trim().slice(0, 80) : "";

  if (!code) {
    res.status(400).type("html").send(
      `<!doctype html><meta charset="utf-8"><title>Invalid invite</title>
       <body style="font-family:system-ui,sans-serif;padding:32px;color:#1f2937">
       <h1>Invalid invite link</h1>
       <p>This invite link is missing a code. Ask the person who invited you to send a fresh link.</p>
       </body>`,
    );
    return;
  }

  const deepLink = buildDeepJoinLink(code, memberName || undefined);
  const safeCode = escapeHtml(code);
  const safeName = memberName ? escapeHtml(memberName) : "";
  const deepLinkAttr = escapeHtml(deepLink);
  const deepLinkJs = escapeJsString(deepLink);

  res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Join ${safeName ? `as ${safeName} ` : ""}— Family Cart OS</title>
  <style>
    :root { color-scheme: light; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, Segoe UI, sans-serif;
      background: #f5f1e9;
      color: #1f2937;
      min-height: 100vh;
    }
    main {
      max-width: 480px;
      margin: 0 auto;
      padding: 32px 24px 64px;
    }
    .badge {
      width: 56px; height: 56px; border-radius: 18px;
      background: #1e3a2a; color: #fff;
      display: flex; align-items: center; justify-content: center;
      font-size: 28px; font-weight: 700;
      margin-bottom: 16px;
    }
    h1 {
      font-size: 26px; letter-spacing: -0.5px; margin: 0 0 8px;
    }
    p { line-height: 1.55; }
    .muted { color: #6b7280; font-size: 14px; }
    .cta {
      display: inline-block;
      background: #1e3a2a; color: #fff;
      text-decoration: none; font-weight: 600;
      padding: 14px 22px; border-radius: 999px;
      margin: 16px 0 8px;
    }
    .code {
      font-size: 22px; letter-spacing: 2px; font-weight: 700;
      background: #fff; border: 1px solid #e5e7eb;
      padding: 12px 16px; border-radius: 10px;
      display: inline-block; margin: 8px 0;
    }
    .card {
      background: #fff; border: 1px solid #e5e7eb;
      border-radius: 14px; padding: 18px; margin-top: 24px;
    }
    .card h2 { font-size: 16px; margin: 0 0 8px; }
    ol { padding-left: 20px; }
    ol li { margin: 6px 0; }
    .row { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 12px; }
    .row a {
      flex: 1; min-width: 140px; text-align: center;
      padding: 10px 14px; border-radius: 10px;
      border: 1px solid #1e3a2a; color: #1e3a2a;
      text-decoration: none; font-weight: 600; font-size: 14px;
      background: #fff;
    }
  </style>
</head>
<body>
  <main>
    <div class="badge">FC</div>
    <h1>Join Family Cart OS</h1>
    <p>You've been invited to join a household${
      safeName ? ` as <strong>${safeName}</strong>` : ""
    }.</p>

    <p>
      <a id="open-app" class="cta" href="${deepLinkAttr}">Open in Family Cart OS</a>
    </p>
    <p class="muted">If the app is installed, this will open it and prefill your invite code${
      safeName ? " and name" : ""
    }.</p>

    <div class="card">
      <h2>Don't have the app yet?</h2>
      <ol>
        <li>Install <strong>Family Cart OS</strong> on your phone.</li>
        <li>Open it and choose <strong>Join household</strong>.</li>
        <li>Enter this invite code:</li>
      </ol>
      <div class="code">${safeCode}</div>
      ${
        safeName
          ? `<p class="muted">Use the name <strong>${safeName}</strong> when prompted, so the app matches you to the right profile.</p>`
          : ""
      }
      <div class="row">
        <a href="https://apps.apple.com/" target="_blank" rel="noopener">App Store</a>
        <a href="https://play.google.com/store" target="_blank" rel="noopener">Google Play</a>
      </div>
    </div>

    <p class="muted" style="margin-top:24px">
      Tip: tap <a href="${deepLinkAttr}">this link</a> again any time to open the app once it's installed.
    </p>
  </main>
  <script>
    // Try to launch the app automatically. If the OS doesn't handle the
    // custom scheme (app not installed), the page stays put and shows the
    // install instructions above.
    (function () {
      try {
        var url = '${deepLinkJs}';
        // Defer slightly so the page paints before the OS prompt.
        setTimeout(function () { window.location.href = url; }, 250);
      } catch (e) {}
    })();
  </script>
</body>
</html>`);
});

export default router;
