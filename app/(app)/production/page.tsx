
"use client";

import { Badge, Card, CardBody, PageHeader } from "@/components/ui";
import { kanbanColumns } from "@/lib/procasting-demo";

const details: Record<string, { product: string; owner: string; progress: number }> = {
  "PC-2026-0159": { product: "Скоба монтажная СМ-04", owner: "Ирина Соколова", progress: 5 },
  "PC-2026-0160": { product: "Шпилька М20x450", owner: "Ирина Соколова", progress: 3 },
  "PC-2026-0156": { product: "Кронштейн усиленный КУ-08", owner: "Марина Ким", progress: 24 },
  "PC-2026-0151": { product: "Анкерный болт М24x600", owner: "Елена Морозова", progress: 42 },
  "PC-2026-0148": { product: "Закладная пластина ЗП-12", owner: "Аскар Нурпеисов", progress: 64 },
  "PC-2026-0152": { product: "Опора трубопровода ОП-16", owner: "Данияр Ахметов", progress: 71 },
  "PC-2026-0154": { product: "Арматурная сетка 200x200", owner: "Сергей Ли", progress: 88 },
  "PC-2026-0147": { product: "Пластина крепежная ПК-10", owner: "Склад", progress: 96 },
  "PC-2026-0142": { product: "Фланец стальной DN150", owner: "Логистика", progress: 100 },
};

export default function ProductionBoardPage() {
  return (
    <div>
      <PageHeader
        title="Production Kanban"
        subtitle="Демонстрационная маршрутизация: перетаскивание карточек можно имитировать на презентации изменением этапа."
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {kanbanColumns.map((column, index) => (
          <Card key={column.title} className="min-h-64">
            <CardBody>
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-brand-navy">{column.title}</h2>
                <Badge tone={index >= 5 ? "orange" : "grey"}>{column.orders.length}</Badge>
              </div>
              <div className="space-y-3">
                {column.orders.map((number) => {
                  const item = details[number];
                  return (
                    <div
                      key={number}
                      draggable
                      className="cursor-grab rounded-lg border border-slate-200 bg-white p-3 shadow-sm active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-brand-navy">{number}</span>
                        <Badge tone={item.progress === 100 ? "green" : "blue"}>{item.progress}%</Badge>
                      </div>
                      <p className="mt-2 text-sm text-brand-navy">{item.product}</p>
                      <p className="mt-1 text-xs text-brand-slate">Ответственный: {item.owner}</p>
                      <div className="mt-3 h-2 rounded-full bg-slate-100">
                        <div className="h-2 rounded-full bg-brand-accent" style={{ width: `${item.progress}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardBody>
          </Card>
        ))}
      </div>
    </div>
  );
}
