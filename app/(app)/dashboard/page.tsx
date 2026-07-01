
"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Factory,
  Gauge,
  Percent,
  Scale,
  TrendingUp,
  Users,
} from "lucide-react";
import { BarGroup } from "@/components/charts/BarGroup";
import { Card, CardBody, CardHeader, PageHeader, StatCard } from "@/components/ui";
import { planFact, workshopLoad } from "@/lib/procasting-demo";

const kpis = [
  { label: "Заказов в работе", value: "18", hint: "7 активных клиентов", icon: ClipboardList, tone: "accent" as const },
  { label: "Выполнено сегодня", value: "6", hint: "142 изделия", icon: CheckCircle2, tone: "success" as const },
  { label: "Просроченные заказы", value: "3", hint: "требуют реакции", icon: AlertTriangle, tone: "danger" as const },
  { label: "Готовность производства", value: "72%", hint: "по открытому портфелю", icon: Gauge, tone: "accent" as const },
  { label: "Расход металла за смену", value: "4,86 т", hint: "лист, круг, арматура", icon: Scale, tone: "default" as const },
  { label: "Потери металла", value: "7,4%", hint: "раскрой и зачистка", icon: TrendingUp, tone: "warning" as const },
  { label: "Процент брака", value: "2,1%", hint: "за текущую неделю", icon: Percent, tone: "warning" as const },
  { label: "Производительность", value: "108%", hint: "норма / факт сотрудников", icon: Users, tone: "success" as const },
];

export default function DashboardPage() {
  const max = Math.max(...planFact.flatMap((p) => [p.plan, p.fact]));

  return (
    <div>
      <PageHeader
        title="PROCASTING Dashboard"
        subtitle="Директор видит статус заказов, загрузку предприятия, расход металла и качество за несколько секунд."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => (
          <StatCard
            key={kpi.label}
            label={kpi.label}
            value={kpi.value}
            hint={kpi.hint}
            icon={kpi.icon}
            tone={kpi.tone}
          />
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="План vs Факт выпуска" />
          <CardBody>
            <div className="space-y-4">
              {planFact.map((point) => (
                <div key={point.day}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium text-brand-navy">{point.day}</span>
                    <span className="text-brand-slate">план {point.plan} шт · факт {point.fact} шт</span>
                  </div>
                  <div className="grid grid-cols-[72px_1fr] items-center gap-3">
                    <span className="text-xs text-brand-slate">План</span>
                    <div className="h-3 rounded-full bg-slate-100">
                      <div className="h-3 rounded-full bg-slate-400" style={{ width: `${(point.plan / max) * 100}%` }} />
                    </div>
                    <span className="text-xs text-brand-slate">Факт</span>
                    <div className="h-3 rounded-full bg-slate-100">
                      <div className="h-3 rounded-full bg-brand-accent" style={{ width: `${(point.fact / max) * 100}%` }} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Загрузка цехов" action={<Factory size={18} className="text-brand-slate" />} />
          <CardBody>
            <BarGroup items={workshopLoad} max={120} warnAt={85} dangerAt={100} />
            <div className="mt-5 rounded-lg bg-surface-muted p-3 text-sm text-brand-slate">
              Узкое место смены: мехобработка. Рекомендуется переназначить 2 задания на второй станок.
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
