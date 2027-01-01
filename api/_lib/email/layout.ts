/**
 * The look of each email that the server sends. Mail clients drop SVG and CSS
 * variables, and Bot Protection can refuse their image proxies, so the picture
 * is table cells and the colors are literal values of `themes.css`.
 */
export const APP_NAME = 'Gridfinity Layout Tool';

const INK = '#1c1b18';
const INK_SOFT = '#5c5a54';
const PAGE = '#f5f4f1';
const PAPER = '#fefefd';
const LINE = '#e8e6e1';
const PLATE = '#141417';
const SOCKET = '#2e2e36';
const ICON_CELL = '#5b5b69';
const AMBER = '#f59e0b';
const ON_PLATE = '#ffffff';

const FONT =
  "font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const TABLE = 'role="presentation" width="100%" cellpadding="0" border="0"';

// Outlook on Windows ignores `max-width`, so a comment that only it reads sets the width.
// The body colors turn dark with the client. The header is dark in both.
const DARK_MODE = `@media (prefers-color-scheme:dark){
.page{background:#0f0f12!important}
.paper{background:#1c1c21!important}
.ink{color:#f4f4f6!important}
.soft{color:#b9b9c4!important}
.line{border-color:#34343d!important}
}`;
const NARROW = `@media (max-width:480px){
.pad{padding-left:24px!important;padding-right:24px!important}
.head{padding-left:21px!important;padding-right:21px!important}
.brand{font-size:19px!important}
.grid{padding-left:18px!important;padding-right:18px!important}
.title{font-size:28px!important}
}`;

// The table has this gap at its edges too, so its side padding is smaller by it.
// A negative margin does not work: Gmail removes it.
const GAP = 6;
const SIDE_SOCKETS = 1;
const BIN_SOCKETS = 5;
const ROW_SOCKETS = SIDE_SOCKETS * 2 + BIN_SOCKETS;

const socket = (height: number): string =>
  `<td height="${height}" bgcolor="${SOCKET}" style="height:${height}px;border-radius:7px;font-size:0;line-height:0">&nbsp;</td>`;
const emptyRow = `<tr>${socket(36).repeat(ROW_SOCKETS)}</tr>`;

/** The app icon as a drawer: one amber bin, with a few words in it. */
function drawer(label: string): string {
  const side = socket(64).repeat(SIDE_SOCKETS);
  const bin = `<td height="64" colspan="${BIN_SOCKETS}" align="center" bgcolor="${AMBER}" style="height:64px;border-radius:7px;${FONT};font-size:28px;line-height:32px;font-weight:700;color:${INK};white-space:nowrap">${label}</td>`;
  return `<table ${TABLE} cellspacing="${GAP}" style="table-layout:fixed;border-collapse:separate;border-spacing:${GAP}px">${emptyRow}<tr>${side}${bin}${side}</tr>${emptyRow}</table>`;
}

const iconCell = (color: string): string =>
  `<td width="10" height="10" bgcolor="${color}" style="width:10px;height:10px;border-radius:2px;font-size:0;line-height:0">&nbsp;</td>`;
const iconRow = (middle: string): string =>
  `<tr>${iconCell(ICON_CELL)}${iconCell(middle)}${iconCell(ICON_CELL)}</tr>`;

/** The app icon and the name of the app. */
const brand = `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:10px"><table role="presentation" cellpadding="0" cellspacing="3" border="0" style="border-collapse:separate;border-spacing:3px">${iconRow(ICON_CELL)}${iconRow(AMBER)}${iconRow(ICON_CELL)}</table></td><td class="brand" style="${FONT};font-size:22px;line-height:28px;font-weight:700;letter-spacing:-0.01em;color:${ON_PLATE}">${APP_NAME}</td></tr></table>`;

/** Text in these parts goes into the HTML as it is, so it must not hold what a person typed. */
export interface EmailParts {
  /** What an inbox shows after the subject. */
  readonly preview: string;
  readonly bin: string;
  readonly title: string;
  readonly lead: string;
  /** Each row: a short name, then one or two sentences. */
  readonly rows: readonly (readonly [name: string, text: string])[];
  readonly button: { readonly label: string; readonly url: string };
  readonly notes: readonly string[];
  /** Why the reader got this email. */
  readonly reason: string;
}

export function emailHtml(parts: EmailParts): string {
  const rows = parts.rows
    .map(
      ([name, text], at) =>
        `<tr><td class="line" style="padding:18px 0;${at === 0 ? '' : `border-top:1px solid ${LINE};`}${FONT}"><div class="ink" style="font-size:16px;line-height:24px;font-weight:600;color:${INK}">${name}</div><div class="soft" style="padding-top:2px;font-size:15px;line-height:23px;color:${INK_SOFT}">${text}</div></td></tr>`
    )
    .join('');
  const notes = parts.notes
    .map(
      (note) =>
        `<p class="soft" style="margin:0 0 10px;${FONT};font-size:14px;line-height:22px;color:${INK_SOFT}">${note}</p>`
    )
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${parts.title}</title>
<style>${DARK_MODE}
${NARROW}</style>
</head>
<body class="page" style="margin:0;padding:0;background:${PAGE}">
<div style="display:none;max-height:0;overflow:hidden;font-size:0;line-height:0">${parts.preview}</div>
<table ${TABLE} cellspacing="0" class="page" bgcolor="${PAGE}" style="background:${PAGE}"><tr><td align="center">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table ${TABLE} cellspacing="0" style="max-width:600px">
<tr><td class="head" bgcolor="${PLATE}" style="padding:28px 37px 20px;background:${PLATE}">${brand}</td></tr>
<tr><td class="grid" bgcolor="${PLATE}" style="padding:0 ${40 - GAP}px;background:${PLATE}">${drawer(parts.bin)}</td></tr>
<tr><td class="pad" bgcolor="${PLATE}" style="padding:22px 40px 40px;background:${PLATE}">
<h1 class="title" style="margin:0;${FONT};font-size:34px;line-height:1.15;font-weight:700;letter-spacing:-0.02em;color:${ON_PLATE}">${parts.title}</h1>
<p style="margin:10px 0 24px;${FONT};font-size:18px;line-height:27px;font-weight:500;color:${ON_PLATE}">${parts.lead}</p>
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${AMBER}" style="border-radius:8px;background:${AMBER}"><a href="${parts.button.url}" style="display:inline-block;padding:13px 24px;${FONT};font-size:16px;line-height:22px;font-weight:600;color:${INK};text-decoration:none">${parts.button.label}</a></td></tr></table>
</td></tr>
<tr><td class="pad paper" bgcolor="${PAPER}" style="padding:14px 40px 26px;background:${PAPER}">
<table ${TABLE} cellspacing="0" style="margin-bottom:10px">${rows}</table>
${notes}
</td></tr>
<tr><td class="pad" style="padding:22px 40px 40px"><p class="soft" style="margin:0;${FONT};font-size:13px;line-height:20px;color:${INK_SOFT}">${parts.reason}<br>${APP_NAME}, by Collective Context, LLC</p></td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body>
</html>`;
}

/** The same email for a client that shows no HTML. */
export function emailText(parts: EmailParts): string {
  return [
    APP_NAME,
    parts.title,
    parts.lead,
    `${parts.button.label}: ${parts.button.url}`,
    ...parts.rows.map(([name, text]) => `${name}\n${text}`),
    ...parts.notes,
    `${parts.reason}\n${APP_NAME}, by Collective Context, LLC`,
  ].join('\n\n');
}
