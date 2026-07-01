
export const procastingOrders = [
  {
    id: "pc-2026-0148",
    number: "PC-2026-0148",
    client: "ТОО KazBuild Metal",
    product: "Закладная пластина ЗП-12 с ребрами",
    qty: 180,
    stage: "Сварка",
    responsible: "Аскар Нурпеисов",
    progress: 64,
    status: "inWork",
    overdue: false,
  },
  {
    id: "pc-2026-0151",
    number: "PC-2026-0151",
    client: "BI Industrial",
    product: "Анкерный болт М24x600",
    qty: 420,
    stage: "Мехобработка",
    responsible: "Елена Морозова",
    progress: 42,
    status: "inWork",
    overdue: false,
  },
  {
    id: "pc-2026-0154",
    number: "PC-2026-0154",
    client: "ТОО BetonTech",
    product: "Арматурная сетка 200x200",
    qty: 95,
    stage: "ОТК",
    responsible: "Сергей Ли",
    progress: 88,
    status: "overdue",
    overdue: true,
  },
  {
    id: "pc-2026-0142",
    number: "PC-2026-0142",
    client: "Qaz Stroy Logistic",
    product: "Фланец стальной DN150",
    qty: 64,
    stage: "Выполнен",
    responsible: "Данияр Ахметов",
    progress: 100,
    status: "done",
    overdue: false,
  },
  {
    id: "pc-2026-0156",
    number: "PC-2026-0156",
    client: "Алматы Монтаж Сервис",
    product: "Кронштейн усиленный КУ-08",
    qty: 260,
    stage: "Резка",
    responsible: "Марина Ким",
    progress: 24,
    status: "inWork",
    overdue: false,
  },
];

export const kanbanColumns = [
  { title: "Получен заказ", orders: ["PC-2026-0159", "PC-2026-0160"] },
  { title: "Резка", orders: ["PC-2026-0156"] },
  { title: "Механическая обработка", orders: ["PC-2026-0151"] },
  { title: "Сварка", orders: ["PC-2026-0148"] },
  { title: "Сборка", orders: ["PC-2026-0152"] },
  { title: "ОТК", orders: ["PC-2026-0154"] },
  { title: "Упаковка", orders: ["PC-2026-0147"] },
  { title: "Отгрузка", orders: ["PC-2026-0142"] },
];

export const workshopLoad = [
  { label: "Резка", value: 78, caption: "3 задания" },
  { label: "Мехобработка", value: 91, caption: "5 заданий" },
  { label: "Сварка", value: 86, caption: "4 задания" },
  { label: "Сборка", value: 67, caption: "2 задания" },
];

export const planFact = [
  { day: "Пн", plan: 96, fact: 88 },
  { day: "Вт", plan: 104, fact: 101 },
  { day: "Ср", plan: 112, fact: 118 },
  { day: "Чт", plan: 108, fact: 96 },
  { day: "Пт", plan: 120, fact: 114 },
  { day: "Сб", plan: 72, fact: 69 },
];

export const orderRoute = [
  { stage: "Получен заказ", at: "01.07.2026 08:35", person: "Ирина Соколова", status: "done" },
  { stage: "Резка", at: "01.07.2026 10:10", person: "Марина Ким", status: "done" },
  { stage: "Механическая обработка", at: "01.07.2026 12:40", person: "Елена Морозова", status: "done" },
  { stage: "Сварка", at: "01.07.2026 15:20", person: "Аскар Нурпеисов", status: "active" },
  { stage: "Сборка", at: "План: 02.07.2026 09:00", person: "Данияр Ахметов", status: "next" },
  { stage: "ОТК", at: "План: 02.07.2026 14:30", person: "Сергей Ли", status: "next" },
  { stage: "Упаковка", at: "План: 02.07.2026 16:00", person: "Склад", status: "next" },
  { stage: "Отгрузка", at: "План: 03.07.2026 10:00", person: "Логистика", status: "next" },
];

export const metalStock = [
  { material: "Лист 10 мм S355", receipt: 3200, issue: 1180, balance: 2020, returns: 146, unit: "кг" },
  { material: "Лист 12 мм 09Г2С", receipt: 2800, issue: 960, balance: 1840, returns: 112, unit: "кг" },
  { material: "Арматура А500С Ø12", receipt: 5400, issue: 2100, balance: 3300, returns: 64, unit: "кг" },
  { material: "Круг стальной Ø40", receipt: 1750, issue: 620, balance: 1130, returns: 38, unit: "кг" },
];

export const qcRows = [
  { product: "Закладная пластина ЗП-12", operator: "Сергей Ли", equipment: "Штангенциркуль Mitutoyo", date: "01.07.2026 16:05", passed: true, reason: "" },
  { product: "Анкерный болт М24x600", operator: "Айжан Омарова", equipment: "Резьбовой калибр М24", date: "01.07.2026 15:35", passed: false, reason: "Отклонение резьбы на 0,4 мм" },
  { product: "Фланец стальной DN150", operator: "Сергей Ли", equipment: "Координатный стол", date: "01.07.2026 14:10", passed: true, reason: "" },
  { product: "Кронштейн усиленный КУ-08", operator: "Айжан Омарова", equipment: "Визуальный контроль сварки", date: "01.07.2026 13:50", passed: false, reason: "Непровар шва 18 мм" },
];
