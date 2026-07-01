
"use client";

import { AlertTriangle, Flame, Gauge, Trophy } from "lucide-react";
import { BarGroup } from "@/components/charts/BarGroup";
import { Badge, Card, CardBody, CardHeader, PageHeader, StatCard } from "@/components/ui";

const employees = [
  { label: "Марина Ким", value: 118, caption: "резка" },
  { label: "Елена Морозова", value: 112, caption: "мехобработка" },
  { label: "Аскар Нурпеисов", value: 106, caption: "сварка" },
  { label: "Данияр Ахметов", value: 98, caption: "сборка" },
];

const bottlenecks = [
  { area: "Мехобработка", load: 91, reason: "очередь на сверление отверстий Ø18" },
  { area: "Сварка", load: 86, reason: "нехватка второго сварочного поста" },
  { area: "ОТК", load: 74, reason: "накопление партий после 15:00" },
];

const losses = [
  [4, 7, 6, 9],
  [5, 8, 11, 6],
  [3, 6, 7, 5],
  [6, 10, 8, 7],
];

const overdue = ["PC-2026-0154 · Арматурная сетка", "PC-2026-0149 · Закладные детали", "PC-2026-0150 · Кронштейны КУ-08"];

export default function AnalyticsPage() {
  return (
    <div>
      <PageHeader
        title="Analytics"
        subtitle="Рейтинг сотрудников, узкие места, тепловая карта потерь и просроченные заказы."
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Лидер смены" value="118%" hint="Марина Ким" icon={Trophy} tone="success" />
        <StatCard label="Узкое место" value="91%" hint="мехобработка" icon={Gauge} tone="warning" />
        <StatCard label="Пик потерь" value="11%" hint="лист 12 мм, среда" icon={Flame} tone="danger" />
        <StatCard label="Просрочено" value="3" hint="заказа" icon={AlertTriangle} tone="danger" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Рейтинг сотрудников" />
          <CardBody>
            <BarGroup items={employees} max={130} warnAt={115} dangerAt={125} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Узкие места производства" />
          <CardBody className="space-y-3">
            {bottlenecks.map((item) => (
              <div key={item.area} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-brand-navy">{item.area}</span>
                  <Badge tone={item.load > 88 ? "red" : "amber"}>{item.load}%</Badge>
                </div>
                <p className="mt-1 text-sm text-brand-slate">{item.reason}</p>
              </div>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Тепловая карта потерь металла" />
          <CardBody>
            <div className="grid grid-cols-4 gap-2">
              {losses.flatMap((row, rowIndex) =>
                row.map((value, colIndex) => (
                  <div
                    key={`${rowIndex}-${colIndex}`}
                    className={`flex h-16 items-center justify-center rounded-lg text-sm font-semibold ${value >= 10 ? "bg-red-100 text-red-700" : value >= 7 ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}
                  >
                    {value}%
                  </div>
                )),
              )}
            </div>
            <p className="mt-3 text-sm text-brand-slate">Строки: тип металла. Колонки: смены недели.</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Просроченные заказы" />
          <CardBody>
            <div className="space-y-3">
              {overdue.map((item) => (
                <div key={item} className="flex items-center justify-between gap-3 rounded-lg border border-red-100 bg-red-50 p-3">
                  <span className="font-medium text-red-700">{item}</span>
                  <Badge tone="red">просрочен</Badge>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
