import type { ShipmentDetail } from "@/lib/services/shipment.service";

/**
 * Printable-form HTML generators for shipments (waybill / act). Pure string
 * builders — no PDF lib. The client opens the route in a new tab and calls
 * window.print(). All output is UTF-8 Cyrillic with inline print styles.
 */

// Грузоотправитель (shipper) — фиксированные реквизиты завода.
const SHIPPER = {
  name: 'ТОО «Каспий Плюс»',
  bin: '—',
  address: 'Республика Казахстан, г. Актау',
  phone: '—',
};

function esc(value: string | null | undefined): string {
  if (value == null) return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoney(n: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(n);
}

function fmtDate(d: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Almaty',
  }).format(d);
}

const BASE_STYLE = `
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", Georgia, serif; color: #111; margin: 0; padding: 24px; font-size: 13px; }
  .doc { max-width: 760px; margin: 0 auto; }
  h1 { font-size: 18px; text-align: center; margin: 0 0 4px; }
  .sub { text-align: center; color: #444; margin: 0 0 20px; }
  .reqs { display: flex; gap: 24px; margin-bottom: 18px; }
  .reqs .col { flex: 1; }
  .reqs .label { font-weight: bold; }
  .reqs p { margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; }
  th, td { border: 1px solid #333; padding: 6px 8px; text-align: left; }
  th { background: #f0f0f0; font-size: 12px; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: bold; }
  .sign { display: flex; gap: 40px; margin-top: 40px; }
  .sign .col { flex: 1; }
  .sign .line { border-top: 1px solid #333; margin-top: 36px; padding-top: 4px; font-size: 11px; color: #555; text-align: center; }
  .meta { margin-bottom: 12px; font-size: 12px; color: #333; }
  @media print {
    body { padding: 0; }
    .noprint { display: none; }
  }
  .toolbar { text-align: center; margin-bottom: 16px; }
  .toolbar button { font-size: 14px; padding: 8px 18px; cursor: pointer; }
`;

function lineRows(s: ShipmentDetail): string {
  return s.lines
    .map(
      (l, i) => `
      <tr>
        <td class="num">${i + 1}</td>
        <td>${esc(l.productCode)} · ${esc(l.productName)}</td>
        <td>${esc(l.unit)}</td>
        <td class="num">${l.qty}</td>
        <td class="num">${fmtMoney(l.unitPrice)}</td>
        <td class="num">${fmtMoney(l.amount)}</td>
      </tr>`,
    )
    .join('');
}

function counterpartyBlock(s: ShipmentDetail): string {
  const c = s.counterparty;
  return `
    <p class="label">Грузополучатель:</p>
    <p>${esc(c.name)}</p>
    ${c.bin ? `<p>БИН/ИИН: ${esc(c.bin)}</p>` : ''}
    ${c.address ? `<p>Адрес: ${esc(c.address)}</p>` : ''}
    ${c.phone ? `<p>Телефон: ${esc(c.phone)}</p>` : ''}
    ${c.contactPerson ? `<p>Контактное лицо: ${esc(c.contactPerson)}</p>` : ''}
  `;
}

function shipperBlock(): string {
  return `
    <p class="label">Грузоотправитель:</p>
    <p>${esc(SHIPPER.name)}</p>
    <p>БИН: ${esc(SHIPPER.bin)}</p>
    <p>Адрес: ${esc(SHIPPER.address)}</p>
    <p>Телефон: ${esc(SHIPPER.phone)}</p>
  `;
}

function page(title: string, inner: string): string {
  return `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>${BASE_STYLE}</style>
</head>
<body>
<div class="doc">
  <div class="toolbar noprint">
    <button type="button" onclick="window.print()">Печать</button>
  </div>
  ${inner}
</div>
</body>
</html>`;
}

/** Накладная на отпуск (РК waybill). */
export function renderWaybillHtml(s: ShipmentDetail): string {
  const inner = `
    <h1>Накладная № ${esc(s.number)}</h1>
    <p class="sub">на отпуск товарно-материальных ценностей</p>
    <div class="meta">
      Дата отгрузки: <b>${fmtDate(s.shippedAt)}</b> &nbsp;·&nbsp;
      Заказ: <b>${esc(s.order.number)}</b>
      ${s.carrier ? ` &nbsp;·&nbsp; Перевозчик: <b>${esc(s.carrier)}</b>` : ''}
    </div>
    <div class="reqs">
      <div class="col">${shipperBlock()}</div>
      <div class="col">${counterpartyBlock(s)}</div>
    </div>
    <table>
      <thead>
        <tr>
          <th class="num">№</th>
          <th>Наименование</th>
          <th>Ед.</th>
          <th class="num">Кол-во</th>
          <th class="num">Цена, ₸</th>
          <th class="num">Сумма, ₸</th>
        </tr>
      </thead>
      <tbody>${lineRows(s)}</tbody>
      <tfoot>
        <tr>
          <td colspan="5" class="num">Итого:</td>
          <td class="num">${fmtMoney(s.total)} ₸</td>
        </tr>
      </tfoot>
    </table>
    <div class="sign">
      <div class="col">
        <div class="line">Отпустил (грузоотправитель), подпись / Ф.И.О.</div>
      </div>
      <div class="col">
        <div class="line">Получил (грузополучатель), подпись / Ф.И.О.</div>
      </div>
    </div>
  `;
  return page(`Накладная ${s.number}`, inner);
}

/** Акт приёма-передачи. */
export function renderActHtml(s: ShipmentDetail): string {
  const inner = `
    <h1>Акт приёма-передачи</h1>
    <p class="sub">к отгрузке № ${esc(s.number)} от ${fmtDate(s.shippedAt)}</p>
    <div class="meta">
      Заказ: <b>${esc(s.order.number)}</b>
      ${s.carrier ? ` &nbsp;·&nbsp; Перевозчик: <b>${esc(s.carrier)}</b>` : ''}
    </div>
    <div class="reqs">
      <div class="col">${shipperBlock()}</div>
      <div class="col">${counterpartyBlock(s)}</div>
    </div>
    <p>
      Грузоотправитель передал, а грузополучатель принял следующую продукцию,
      изготовленную по заказу ${esc(s.order.number)}, в полном объёме и
      надлежащего качества:
    </p>
    <table>
      <thead>
        <tr>
          <th class="num">№</th>
          <th>Наименование</th>
          <th>Ед.</th>
          <th class="num">Кол-во</th>
          <th class="num">Цена, ₸</th>
          <th class="num">Сумма, ₸</th>
        </tr>
      </thead>
      <tbody>${lineRows(s)}</tbody>
      <tfoot>
        <tr>
          <td colspan="5" class="num">Итого к передаче:</td>
          <td class="num">${fmtMoney(s.total)} ₸</td>
        </tr>
      </tfoot>
    </table>
    <p>
      Стороны претензий друг к другу по количеству и качеству переданной
      продукции не имеют.
    </p>
    <div class="sign">
      <div class="col">
        <div class="line">Сдал (грузоотправитель), подпись / Ф.И.О.</div>
      </div>
      <div class="col">
        <div class="line">Принял (грузополучатель), подпись / Ф.И.О.</div>
      </div>
    </div>
  `;
  return page(`Акт ${s.number}`, inner);
}
