
"use client";

import { useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { Button, Card, CardBody, CardHeader, PageHeader, StatCard } from "@/components/ui";

const parts = [
  "left-[8%] top-[10%] h-[22%] w-[28%]",
  "left-[40%] top-[10%] h-[18%] w-[22%]",
  "left-[66%] top-[12%] h-[28%] w-[22%]",
  "left-[10%] top-[38%] h-[20%] w-[34%]",
  "left-[48%] top-[36%] h-[24%] w-[18%]",
  "left-[12%] top-[65%] h-[22%] w-[24%]",
  "left-[42%] top-[66%] h-[18%] w-[30%]",
];

export default function NestingPage() {
  const [sent, setSent] = useState(false);

  return (
    <div>
      <PageHeader
        title="Nesting"
        subtitle="Демонстрационная визуализация раскроя металлического листа и возврата полезного остатка на склад."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Лист 12 мм 09Г2С · 6000 x 1500 мм" />
          <CardBody>
            <div className="relative aspect-[16/7] rounded-lg border-2 border-brand-navy bg-slate-100">
              {parts.map((className, index) => (
                <div
                  key={className}
                  className={`absolute rounded border-2 border-brand-accent bg-brand-accent/15 ${className}`}
                >
                  <span className="absolute left-2 top-1 text-xs font-semibold text-brand-navy">D{index + 1}</span>
                </div>
              ))}
              <div className="absolute bottom-[9%] right-[8%] h-[24%] w-[18%] rounded border-2 border-dashed border-emerald-500 bg-emerald-50">
                <span className="absolute left-2 top-1 text-xs font-semibold text-emerald-700">остаток</span>
              </div>
            </div>
          </CardBody>
        </Card>

        <div className="space-y-4">
          <StatCard label="КИМ" value="86,8%" hint="коэффициент использования материала" tone="success" />
          <StatCard label="Процент остатка" value="13,2%" hint="деловой остаток" tone="warning" />
          <StatCard label="Площадь остатка" value="1,18 м²" hint="доступна для повторного раскроя" />

          <Card>
            <CardBody>
              <Button className="w-full" onClick={() => setSent(true)}>
                <RotateCcw size={18} />
                Отправить остаток обратно на склад
              </Button>
              {sent && (
                <div className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">
                  <div className="flex items-center gap-2 font-medium">
                    <CheckCircle2 size={16} />
                    Остаток получил QR-код RET-2026-048
                  </div>
                  <p className="mt-1">Запись добавлена в интеллектуальный склад как деловой возврат.</p>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
