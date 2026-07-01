
"use client";

import { Camera, FileText, PackageCheck, Route, Scale, UserRound } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, PageHeader, StatCard } from "@/components/ui";
import { orderRoute } from "@/lib/procasting-demo";

const spec = [
  { name: "Лист 12 мм 09Г2С", qty: "1 180 кг" },
  { name: "Ребро жесткости 80x12", qty: "360 шт" },
  { name: "Проволока сварочная ER70S-6", qty: "18 кг" },
  { name: "Грунт антикоррозионный", qty: "24 л" },
];

const operations = [
  { time: "01.07.2026 08:35", operation: "Заказ принят в работу", person: "Ирина Соколова" },
  { time: "01.07.2026 09:15", operation: "Металл выдан со склада", person: "Нурлан Садыков" },
  { time: "01.07.2026 10:10", operation: "Раскрой листа завершен", person: "Марина Ким" },
  { time: "01.07.2026 12:40", operation: "Сверление отверстий Ø18", person: "Елена Морозова" },
  { time: "01.07.2026 15:20", operation: "Сварка ребер жесткости", person: "Аскар Нурпеисов" },
];

export default function OrderCardPage() {
  return (
    <div>
      <PageHeader
        title="Order Card · PC-2026-0148"
        subtitle="Полная история изделия: клиент, чертеж, спецификация, маршрут, операции, фото и материальный баланс."
      />

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatCard label="Клиент" value="KazBuild Metal" hint="договор KBM-77/26" icon={UserRound} />
        <StatCard label="Изделие" value="ЗП-12" hint="закладная пластина с ребрами" icon={FileText} tone="accent" />
        <StatCard label="Готовность" value="64%" hint="текущий этап: сварка" icon={PackageCheck} tone="warning" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Чертеж" />
          <CardBody>
            <div className="aspect-[4/3] rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4">
              <div className="relative h-full rounded border-2 border-brand-navy/60">
                <div className="absolute left-[18%] top-[22%] h-[56%] w-[64%] border-2 border-brand-accent" />
                <div className="absolute left-[28%] top-[35%] h-8 w-8 rounded-full border-2 border-brand-navy" />
                <div className="absolute right-[28%] top-[35%] h-8 w-8 rounded-full border-2 border-brand-navy" />
                <div className="absolute bottom-3 right-3 text-xs font-semibold text-brand-slate">DWG-ZP-12-048</div>
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Спецификация" />
          <CardBody className="space-y-3">
            {spec.map((row) => (
              <div key={row.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-brand-navy">{row.name}</span>
                <span className="font-medium text-brand-slate">{row.qty}</span>
              </div>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Материальный баланс" action={<Scale size={18} className="text-brand-slate" />} />
          <CardBody className="space-y-3">
            <Balance label="Выдано металла" value="1 180 кг" />
            <Balance label="Использовано" value="1 024 кг" />
            <Balance label="Остаток" value="156 кг" accent />
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">Остаток оформлен как деловой возврат и готов к QR-маркировке.</div>
          </CardBody>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Маршрут производства" action={<Route size={18} className="text-brand-slate" />} />
          <CardBody>
            <ol className="space-y-3">
              {orderRoute.map((step) => (
                <li key={step.stage} className="flex gap-3">
                  <span className={`mt-1 h-3 w-3 rounded-full ${step.status === "done" ? "bg-emerald-500" : step.status === "active" ? "bg-brand-accent" : "bg-slate-300"}`} />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-brand-navy">{step.stage}</span>
                      {step.status === "active" && <Badge tone="blue">сейчас</Badge>}
                    </div>
                    <p className="text-xs text-brand-slate">{step.at} · {step.person}</p>
                  </div>
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="История операций" />
          <CardBody>
            <div className="space-y-3">
              {operations.map((item) => (
                <div key={`${item.time}-${item.operation}`} className="rounded-lg border border-slate-200 p-3">
                  <p className="font-medium text-brand-navy">{item.operation}</p>
                  <p className="mt-1 text-xs text-brand-slate">{item.time} · исполнитель: {item.person}</p>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Фотографии изделия" action={<Camera size={18} className="text-brand-slate" />} />
        <CardBody>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {["После резки", "После мехобработки", "Сварка ребер"].map((title, index) => (
              <div key={title} className="aspect-video rounded-lg border border-slate-200 bg-slate-100 p-3">
                <div className="flex h-full items-center justify-center rounded bg-white text-sm font-medium text-brand-slate">
                  Фото {index + 1}: {title}
                </div>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

function Balance({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-brand-slate">{label}</span>
      <span className={accent ? "font-semibold text-emerald-700" : "font-semibold text-brand-navy"}>{value}</span>
    </div>
  );
}
