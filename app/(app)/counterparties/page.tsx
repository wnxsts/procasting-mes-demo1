"use client";

import { useState } from "react";
import { Plus, AlertTriangle, Pencil, Search } from "lucide-react";
import { apiList, apiPost, apiPatch, ApiError } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardBody,
  PageHeader,
  Table,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  EmptyState,
  useToast,
  type Column,
  type SelectOption,
} from "@/components/ui";
import { CP_KIND_LABEL, type CounterpartyRow, type CounterpartyKind } from "../orders/_types";

const KIND_OPTIONS: SelectOption[] = [
  { value: "TOO", label: "ТОО" },
  { value: "IP", label: "ИП" },
  { value: "INDIVIDUAL", label: "Физ. лицо" },
];

interface FormState {
  kind: CounterpartyKind;
  name: string;
  bin: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  note: string;
}

function emptyForm(): FormState {
  return {
    kind: "TOO",
    name: "",
    bin: "",
    contactPerson: "",
    phone: "",
    email: "",
    address: "",
    note: "",
  };
}

export default function CounterpartiesPage() {
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();
  const canEdit = user?.role === "MANAGER" || user?.role === "ADMIN";

  const [rows, setRows] = useState<CounterpartyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  function load(q = "") {
    setLoading(true);
    setError(false);
    const params = q ? `?q=${encodeURIComponent(q)}` : "";
    apiList<CounterpartyRow>(`/counterparties${params}`)
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load();
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setFormError("");
    setModalOpen(true);
  }

  function openEdit(row: CounterpartyRow) {
    setEditingId(row.id);
    setForm({
      kind: row.kind,
      name: row.name,
      bin: row.bin ?? "",
      contactPerson: row.contactPerson ?? "",
      phone: row.phone ?? "",
      email: row.email ?? "",
      address: row.address ?? "",
      note: row.note ?? "",
    });
    setFormError("");
    setModalOpen(true);
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function save() {
    if (!form.name.trim()) {
      setFormError("Укажите наименование");
      return;
    }
    setSaving(true);
    const body = {
      kind: form.kind,
      name: form.name.trim(),
      bin: form.bin.trim() || null,
      contactPerson: form.contactPerson.trim() || null,
      phone: form.phone.trim() || null,
      email: form.email.trim() || null,
      address: form.address.trim() || null,
      note: form.note.trim() || null,
    };
    const req = editingId
      ? apiPatch(`/counterparties/${editingId}`, body)
      : apiPost("/counterparties", body);
    req
      .then(() => {
        toast.success(editingId ? "Контрагент обновлён" : "Контрагент создан");
        setSaving(false);
        setModalOpen(false);
        load(search.trim());
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Не удалось сохранить");
      });
  }

  const columns: Column<CounterpartyRow>[] = [
    {
      key: "name",
      header: "Наименование",
      cell: (c) => <span className="font-medium text-brand-navy">{c.name}</span>,
    },
    {
      key: "kind",
      header: "Тип",
      cell: (c) => <Badge tone="grey">{CP_KIND_LABEL[c.kind]}</Badge>,
    },
    { key: "bin", header: "БИН/ИИН", cell: (c) => c.bin || "—" },
    { key: "contact", header: "Контакт", cell: (c) => c.contactPerson || "—" },
    { key: "phone", header: "Телефон", cell: (c) => c.phone || "—" },
    ...(canEdit
      ? [
          {
            key: "actions",
            header: "",
            align: "right" as const,
            cell: (c: CounterpartyRow) => (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => openEdit(c)}
                aria-label="Редактировать"
              >
                <Pencil size={16} />
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <PageHeader
        title="Контрагенты"
        subtitle="Справочник заказчиков и поставщиков"
        actions={
          canEdit ? (
            <Button onClick={openCreate}>
              <Plus size={18} />
              Добавить
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardBody className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label={t("common.search")}
              placeholder="Наименование или БИН"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") load(search.trim());
              }}
            />
          </div>
          <Button variant="secondary" onClick={() => load(search.trim())}>
            <Search size={18} />
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0 sm:p-2">
          {error ? (
            <EmptyState
              icon={AlertTriangle}
              title={t("common.error")}
              action={
                <Button variant="secondary" size="sm" onClick={() => load(search.trim())}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : (
            <Table
              columns={columns}
              rows={rows}
              rowKey={(c) => c.id}
              loading={loading}
              empty={<EmptyState title={t("common.empty")} />}
            />
          )}
        </CardBody>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => (saving ? undefined : setModalOpen(false))}
        title={editingId ? "Редактировать контрагента" : "Новый контрагент"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} loading={saving}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Тип"
            options={KIND_OPTIONS}
            value={form.kind}
            onChange={(e) => set("kind", e.target.value as CounterpartyKind)}
          />
          <Input label="БИН/ИИН" value={form.bin} onChange={(e) => set("bin", e.target.value)} />
          <div className="sm:col-span-2">
            <Input
              label="Наименование"
              value={form.name}
              error={formError}
              onChange={(e) => set("name", e.target.value)}
            />
          </div>
          <Input
            label="Контактное лицо"
            value={form.contactPerson}
            onChange={(e) => set("contactPerson", e.target.value)}
          />
          <Input label="Телефон" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          <Input
            label="Email"
            type="email"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
          />
          <Input
            label="Адрес"
            value={form.address}
            onChange={(e) => set("address", e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input
              label="Примечание"
              value={form.note}
              onChange={(e) => set("note", e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
