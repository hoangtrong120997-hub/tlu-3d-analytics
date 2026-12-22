"use client";

import dynamic from "next/dynamic";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  BrainCircuit,
  ChartNoAxesCombined,
  CircleHelp,
  Clock3,
  Expand,
  Focus,
  GraduationCap,
  Layers3,
  MousePointer2,
  Orbit,
  RotateCw,
  TriangleAlert,
  UsersRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import type { AnalyticsData } from "../lib/analytics";
import type { SceneHover } from "./SceneCanvas";

const SceneCanvas = dynamic(() => import("./SceneCanvas"), {
  ssr: false,
  loading: () => (
    <div className="scene-loading">
      <span className="loading-orbit" />
      <span>Đang dựng sa bàn dữ liệu…</span>
    </div>
  ),
});

type DashboardProps = { data: AnalyticsData };
type Observation = { label: string; value: string };
type SceneNote = {
  value: string;
  valueLabel: string;
  summary: string;
  observations: Observation[];
  progress: number;
  progressLabel: string;
};
type LegendItem = { color: string; label: string };

const sceneList: {
  name: string;
  shortName: string;
  kind: string;
  icon: LucideIcon;
}[] = [
  { name: "Học phần trượt", shortName: "Học phần", kind: "01", icon: BookOpen },
  { name: "GPA theo ngành", shortName: "Ngành", kind: "02", icon: GraduationCap },
  { name: "Theo học kỳ", shortName: "Học kỳ", kind: "03", icon: Activity },
  { name: "Tự học × làm thêm", shortName: "Thời gian", kind: "04", icon: Clock3 },
  { name: "Tương quan yếu tố", shortName: "Tương quan", kind: "05", icon: ChartNoAxesCombined },
  { name: "Mức độ rủi ro", shortName: "Rủi ro", kind: "06", icon: TriangleAlert },
  { name: "Dự báo Random Forest", shortName: "Dự báo", kind: "07", icon: BrainCircuit },
  { name: "Can thiệp sớm", shortName: "Can thiệp", kind: "08", icon: Layers3 },
];

const sceneCopy = [
  {
    title: "Những học phần cần được chú ý",
    subtitle: "Tỷ lệ trượt cao nhất trong bộ dữ liệu",
    reading: "Các học phần đứng đầu theo tỷ lệ trượt.",
  },
  {
    title: "Khoảng cách GPA giữa các ngành",
    subtitle: "Đặt cạnh ngưỡng GPA 2.0",
    reading: "So sánh GPA trung bình và tỷ lệ cảnh báo của từng ngành.",
  },
  {
    title: "Điểm số qua tám học kỳ",
    subtitle: "Điểm TB và tỷ lệ qua môn theo thời gian",
    reading: "Mỗi điểm trên dải là một học kỳ; chạm vào điểm để xem số liệu chính xác.",
  },
  {
    title: "Thời gian học và GPA",
    subtitle: "Ma trận GPA trung bình theo hai nhóm thời gian",
    reading: "Mỗi khối là một tổ hợp giờ tự học và giờ làm thêm.",
  },
  {
    title: "Các yếu tố chuyển động cùng nhau",
    subtitle: "Ma trận tương quan Pearson trong dữ liệu",
    reading: "Đỏ thể hiện tương quan âm, cyan dương; di chuột lên ô để xem hệ số chính xác.",
  },
  {
    title: "Cảnh báo tăng theo mức rủi ro",
    subtitle: "Bốn nhóm được chia theo số tín hiệu rủi ro sớm",
    reading: "Chiều cao beacon theo tỷ lệ cảnh báo của từng nhóm.",
  },
  {
    title: "Tín hiệu dự báo từ Random Forest",
    subtitle: "Importance của mười yếu tố được cung cấp",
    reading: "Xếp hạng từ importance cao xuống thấp; giá trị giữ nguyên theo tệp.",
  },
  {
    title: "Từ tín hiệu đến hành động",
    subtitle: "Tổng quan nhóm cần được theo dõi sớm",
    reading: "Ưu tiên kiểm tra các tín hiệu học kỳ đầu, không xem chúng là quan hệ nhân quả.",
  },
];

const sceneLegends: LegendItem[][] = [
  [
    { color: "#F43F5E", label: "Top 3" },
    { color: "#F97316", label: "#4–6" },
    { color: "#F59E0B", label: "#7–10" },
  ],
  [
    { color: "#F43F5E", label: "GPA < 2.4" },
    { color: "#F59E0B", label: "2.4–2.6" },
    { color: "#10B981", label: "GPA ≥ 2.6" },
    { color: "#06B6D4", label: "Ngưỡng 2.0" },
  ],
  [
    { color: "#10B981", label: "Điểm TB" },
    { color: "#06B6D4", label: "Tỷ lệ qua" },
  ],
  [
    { color: "#F43F5E", label: "GPA < 2.0" },
    { color: "#F59E0B", label: "2.0–2.49" },
    { color: "#10B981", label: "GPA ≥ 2.5" },
  ],
  [
    { color: "#F43F5E", label: "Tương quan âm" },
    { color: "#64748B", label: "Gần 0" },
    { color: "#06B6D4", label: "Tương quan dương" },
  ],
  [
    { color: "#10B981", label: "Thấp" },
    { color: "#06B6D4", label: "Trung bình" },
    { color: "#F59E0B", label: "Cao" },
    { color: "#F43F5E", label: "Rất cao" },
  ],
  [
    { color: "#06B6D4", label: "Top 3" },
    { color: "#10B981", label: "Yếu tố khác" },
  ],
  [
    { color: "#F43F5E", label: "Nhóm nguy cơ" },
    { color: "#38BDF8", label: "Importance cao" },
    { color: "#F59E0B", label: "Tín hiệu khác" },
  ],
];

const sceneAccents = [
  "#F43F5E",
  "#06B6D4",
  "#10B981",
  "#10B981",
  "#06B6D4",
  "#F43F5E",
  "#06B6D4",
  "#F59E0B",
];

function getSceneNote(index: number, data: AnalyticsData): SceneNote {
  if (index === 0) {
    const [first, second, third] = data.top10_fail;
    return {
      value: `${(first.ty_le_truot * 100).toFixed(1)}%`,
      valueLabel: "cao nhất · tỷ lệ trượt",
      summary: `${first.ma_hp} — ${first.ten_hp} đứng đầu nhóm 10 học phần có tỷ lệ trượt cao nhất.`,
      progress: first.ty_le_truot * 100,
      progressLabel: "Tỷ lệ trượt",
      observations: [
        { label: "Điểm TB", value: first.diem_tb.toFixed(3) },
        { label: `#2 · ${second.ma_hp}`, value: `${(second.ty_le_truot * 100).toFixed(1)}%` },
        { label: `#3 · ${third.ma_hp}`, value: `${(third.ty_le_truot * 100).toFixed(1)}%` },
      ],
    };
  }

  if (index === 1) {
    const highestWarning = [...data.by_major].sort(
      (a, b) => b.ty_le_canh_bao - a.ty_le_canh_bao,
    )[0];
    const highestGpa = [...data.by_major].sort((a, b) => b.gpa_4_tb - a.gpa_4_tb)[0];
    return {
      value: `${(highestWarning.ty_le_canh_bao * 100).toFixed(1)}%`,
      valueLabel: "cảnh báo · cao nhất",
      summary: `${highestWarning.nganh} có tỷ lệ cảnh báo cao nhất trong năm ngành được thống kê.`,
      progress: highestWarning.ty_le_canh_bao * 100,
      progressLabel: "Tỷ lệ cảnh báo",
      observations: [
        { label: "GPA ngành này", value: highestWarning.gpa_4_tb.toFixed(3) },
        { label: "GPA cao nhất", value: highestGpa.gpa_4_tb.toFixed(3) },
        { label: "Ngành GPA cao nhất", value: highestGpa.nganh },
      ],
    };
  }

  if (index === 2) {
    const first = data.by_semester[0];
    const last = data.by_semester[data.by_semester.length - 1];
    const change = last.diem_tb - first.diem_tb;
    const passChange = (last.ty_le_qua - first.ty_le_qua) * 100;
    return {
      value: `${change >= 0 ? "+" : ""}${change.toFixed(3)}`,
      valueLabel: "điểm TB · đầu đến cuối chuỗi",
      summary: `Điểm trung bình thay đổi ${change >= 0 ? "tăng" : "giảm"} từ ${first.diem_tb.toFixed(4)} lên ${last.diem_tb.toFixed(4)}.`,
      progress: (last.diem_tb / 10) * 100,
      progressLabel: "Điểm TB kỳ cuối · thang 10",
      observations: [
        { label: "Qua môn · kỳ đầu", value: `${(first.ty_le_qua * 100).toFixed(2)}%` },
        { label: "Qua môn · kỳ cuối", value: `${(last.ty_le_qua * 100).toFixed(2)}%` },
        { label: "Chênh lệch qua môn", value: `${passChange >= 0 ? "+" : ""}${passChange.toFixed(2)} điểm %` },
      ],
    };
  }

  if (index === 3) {
    const workGroups = ["Không", "Dưới 10h/tuần", "10-20h/tuần", "Trên 20h/tuần"] as const;
    const cells = data.study_vs_work.flatMap((row) =>
      workGroups.map((work) => ({
        study: row.nhom_tu_hoc,
        work,
        gpa: row[work],
      })),
    );
    const highest = [...cells].sort((a, b) => b.gpa - a.gpa)[0];
    const lowest = [...cells].sort((a, b) => a.gpa - b.gpa)[0];
    return {
      value: highest.gpa.toFixed(2),
      valueLabel: "GPA trung bình · ô cao nhất",
      summary: `Giá trị cao nhất là ${highest.study} tự học, ${highest.work.toLowerCase()} làm thêm.`,
      progress: (highest.gpa / 4) * 100,
      progressLabel: "GPA · thang 4",
      observations: [
        { label: "GPA ô thấp nhất", value: lowest.gpa.toFixed(2) },
        { label: "Tự học · ô cao nhất", value: highest.study },
        { label: "Làm thêm · ô cao nhất", value: highest.work },
      ],
    };
  }

  if (index === 4) {
    const gpa = data.corr_matrix.gpa_4;
    return {
      value: gpa.vang_tb.toFixed(2),
      valueLabel: "tương quan GPA × số buổi vắng TB",
      summary: "Trong các cặp được nêu, số buổi vắng có tương quan âm mạnh với GPA; đây không phải bằng chứng nhân quả.",
      progress: Math.abs(gpa.vang_tb) * 100,
      progressLabel: "Độ lớn tương quan",
      observations: [
        { label: "GPA × tự học/tuần", value: `+${gpa.gio_tu_hoc_tuan.toFixed(2)}` },
        { label: "GPA × điểm đầu vào", value: `+${gpa.diem_dau_vao.toFixed(2)}` },
        { label: "GPA × game / MXH", value: gpa.gio_game_mxh_ngay.toFixed(2) },
      ],
    };
  }

  if (index === 5) {
    const groups = data.risk_groups;
    const highest = [...groups].sort((a, b) => b.ty_le_canh_bao - a.ty_le_canh_bao)[0];
    const lowest = [...groups].sort((a, b) => a.ty_le_canh_bao - b.ty_le_canh_bao)[0];
    return {
      value: `${(highest.ty_le_canh_bao * 100).toFixed(1)}%`,
      valueLabel: "cảnh báo · nhóm rủi ro cao nhất",
      summary: `${highest.muc_rui_ro} có ${highest.so_sv} sinh viên; nhóm ${lowest.muc_rui_ro} có tỷ lệ cảnh báo thấp nhất.`,
      progress: highest.ty_le_canh_bao * 100,
      progressLabel: "Tỷ lệ cảnh báo",
      observations: [
        { label: "GPA TB · nhóm cao nhất", value: highest.gpa_4_tb.toFixed(3) },
        { label: "Môn nợ TB", value: highest.so_mon_no_tb.toFixed(3) },
        { label: "Tỷ lệ cảnh báo · nhóm thấp nhất", value: `${(lowest.ty_le_canh_bao * 100).toFixed(1)}%` },
      ],
    };
  }

  if (index === 6) {
    const top = [...data.rf_importance].sort((a, b) => b.importance - a.importance);
    return {
      value: `${(top[0].importance * 100).toFixed(2)}%`,
      valueLabel: "importance · GPA học kỳ 1",
      summary: "GPA học kỳ 1 có importance cao nhất trong mười yếu tố Random Forest được cung cấp.",
      progress: top[0].importance * 100,
      progressLabel: "Importance cao nhất",
      observations: top.slice(1, 4).map((item) => ({
        label:
          item.feature === "vang_hk1"
            ? "Số buổi vắng · HK1"
            : item.feature === "diem_dau_vao"
              ? "Điểm đầu vào"
              : item.feature === "no_hk1"
                ? "Môn nợ · HK1"
                : item.feature,
        value: `${(item.importance * 100).toFixed(2)}%`,
      })),
    };
  }

  return {
    value: data.overview.early_warning_count.toLocaleString("vi-VN"),
    valueLabel: "nguy cơ cao · p ≥ 70%",
    summary: "Số sinh viên thuộc nhóm K33–K35 đã học từ 4 học kỳ trở lên.",
    progress: data.overview.rf_recall_risk * 100,
    progressLabel: "Recall nhóm nguy cơ",
    observations: [
      { label: "Độ chính xác RF", value: `${(data.overview.rf_accuracy * 100).toFixed(0)}%` },
      { label: "Recall nhóm nguy cơ", value: `${(data.overview.rf_recall_risk * 100).toFixed(0)}%` },
      { label: "Tổng số bản ghi", value: data.overview.total_records.toLocaleString("vi-VN") },
    ],
  };
}

function formatSemesterRange(data: AnalyticsData) {
  const semesters = data.by_semester;
  const format = (semester: string) => semester.replace("_", " · ");
  return `${format(semesters[0].hoc_ky)} — ${format(semesters[semesters.length - 1].hoc_ky)}`;
}

function KPI({
  icon: Icon,
  label,
  value,
  detail,
  onClick,
  accent = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  onClick: () => void;
  accent?: boolean;
}) {
  return (
    <motion.button
      type="button"
      className={`kpi-card glass${accent ? " kpi-card-accent" : ""}`}
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={`Mở chi tiết ${label.toLowerCase()}: ${value}`}
      whileHover={{ y: -3, transition: { type: "spring", stiffness: 360, damping: 24 } }}
    >
      <span className="kpi-topline">
        <span className="kpi-icon"><Icon size={15} strokeWidth={1.7} /></span>
        <span>{label}</span>
        <Expand className="kpi-expand" size={13} />
      </span>
      <span className="kpi-value number">{value}</span>
      <span className="kpi-detail">{detail}</span>
    </motion.button>
  );
}

const workGroups = ["Không", "Dưới 10h/tuần", "10-20h/tuần", "Trên 20h/tuần"] as const;

function KpiDetailDrawer({
  index,
  data,
  onClose,
  onNavigate,
}: {
  index: number | null;
  data: AnalyticsData;
  onClose: () => void;
  onNavigate: (scene: number) => void;
}) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (index === null) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [index, onClose]);

  if (index === null) return null;

  const titles = [
    "Sinh viên theo ngành",
    "Diễn biến theo học kỳ",
    "Phân bố điểm và học phần",
    "Rủi ro học vụ & mô hình",
  ];

  return (
    <motion.div
      className="kpi-drawer-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.section
        className="kpi-drawer glass"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kpi-drawer-title"
        initial={{ opacity: 0, x: 28 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: 28 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="kpi-drawer-header">
          <div>
            <span className="eyebrow"><span className="eyebrow-rule" /> CHI TIẾT TỪ TỆP DỮ LIỆU</span>
            <h2 id="kpi-drawer-title">{titles[index]}</h2>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="drawer-close"
            onClick={onClose}
            aria-label="Đóng bảng chi tiết"
          >
            <X size={17} />
          </button>
        </header>

        <div className="kpi-drawer-content">
          {index === 0 && (
            <>
              <div className="drawer-note">
                {data.overview.early_warning_count.toLocaleString("vi-VN")} sinh viên nguy cơ cao thuộc nhóm K33–K35 đã học từ 4 học kỳ trở lên.
              </div>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Ngành</th><th>Số SV</th><th>GPA TB</th><th>Tự học TB</th><th>Cảnh báo</th></tr></thead>
                  <tbody>
                    {data.by_major.map((item) => (
                      <tr key={item.nganh}>
                        <th scope="row">{item.nganh}</th>
                        <td>{item.so_sv.toLocaleString("vi-VN")}</td>
                        <td>{item.gpa_4_tb.toFixed(3)}</td>
                        <td>{item.tu_hoc_tb.toFixed(3)} h/tuần</td>
                        <td>{(item.ty_le_canh_bao * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {index === 1 && (
            <>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Học kỳ</th><th>Điểm TB / 10</th><th>Qua môn</th></tr></thead>
                  <tbody>
                    {data.by_semester.map((item) => (
                      <tr key={item.hoc_ky}>
                        <th scope="row">{item.hoc_ky.replace("_", " · ")}</th>
                        <td>{item.diem_tb.toFixed(4)}</td>
                        <td>{(item.ty_le_qua * 100).toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" className="drawer-link" onClick={() => onNavigate(2)}>
                Mở Cảnh 03 · Theo học kỳ <ArrowRight size={14} />
              </button>
            </>
          )}

          {index === 2 && (
            <>
              <div className="drawer-summary-grid">
                <div><span>Điểm TB · thang 10</span><strong>{data.overview.avg_score_10.toFixed(2)}</strong></div>
                <div><span>GPA TB · thang 4</span><strong>{data.overview.avg_gpa_4.toFixed(2)}</strong></div>
              </div>
              <h3>Top 10 học phần trượt cao nhất</h3>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>#</th><th>Mã HP</th><th>Học phần</th><th>Trượt</th><th>Điểm TB</th></tr></thead>
                  <tbody>
                    {data.top10_fail.map((item, position) => (
                      <tr key={item.ma_hp}>
                        <td>{position + 1}</td>
                        <th scope="row">{item.ma_hp}</th>
                        <td>{item.ten_hp}</td>
                        <td>{(item.ty_le_truot * 100).toFixed(1)}%</td>
                        <td>{item.diem_tb.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Ma trận GPA · Tự học × Làm thêm</h3>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Tự học</th>{workGroups.map((work) => <th key={work}>{work}</th>)}</tr>
                  </thead>
                  <tbody>
                    {data.study_vs_work.map((row) => (
                      <tr key={row.nhom_tu_hoc}>
                        <th scope="row">{row.nhom_tu_hoc}</th>
                        {workGroups.map((work) => <td key={work}>{row[work].toFixed(2)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {index === 3 && (
            <>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead><tr><th>Mức rủi ro</th><th>Số SV</th><th>GPA TB</th><th>Môn nợ TB</th><th>Cảnh báo</th></tr></thead>
                  <tbody>
                    {data.risk_groups.map((item) => (
                      <tr key={item.muc_rui_ro}>
                        <th scope="row">{item.muc_rui_ro}</th>
                        <td>{item.so_sv.toLocaleString("vi-VN")}</td>
                        <td>{item.gpa_4_tb.toFixed(3)}</td>
                        <td>{item.so_mon_no_tb.toFixed(3)}</td>
                        <td>{(item.ty_le_canh_bao * 100).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="drawer-summary-grid">
                <div><span>Random Forest · Accuracy</span><strong>{(data.overview.rf_accuracy * 100).toFixed(0)}%</strong></div>
                <div><span>Recall nhóm nguy cơ</span><strong>{(data.overview.rf_recall_risk * 100).toFixed(0)}%</strong></div>
              </div>
            </>
          )}
        </div>
      </motion.section>
    </motion.div>
  );
}

export default function AnalyticsDashboard({ data }: DashboardProps) {
  const [activeScene, setActiveScene] = useState(0);
  const [sceneGeneration, setSceneGeneration] = useState(0);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetVersion, setResetVersion] = useState(0);
  const [selectedItem, setSelectedItem] = useState<SceneHover | null>(null);
  const [hoveredItem, setHoveredItem] = useState<SceneHover | null>(null);
  const [activeKpi, setActiveKpi] = useState<number | null>(null);
  const selectScene = useCallback((scene: number) => {
    setActiveScene(Math.max(0, Math.min(sceneList.length - 1, scene)));
    setSceneGeneration((current) => current + 1);
    setSelectedItem(null);
    setHoveredItem(null);
  }, []);
  const handleSceneHover = useCallback((hover: SceneHover | null) => {
    setHoveredItem(hover);
  }, []);
  const handleSceneSelection = useCallback((item: SceneHover | null) => {
    setSelectedItem(item);
  }, []);
  const closeKpiDrawer = useCallback(() => {
    setActiveKpi(null);
  }, []);
  const navigateFromKpi = useCallback((scene: number) => {
    setActiveKpi(null);
    selectScene(scene);
  }, [selectScene]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (activeKpi !== null || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
      ) {
        return;
      }
      if (/^[1-8]$/.test(event.key)) {
        selectScene(Number(event.key) - 1);
      } else if (event.key === "ArrowRight") {
        selectScene(activeScene + 1);
      } else if (event.key === "ArrowLeft") {
        selectScene(activeScene - 1);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeKpi, activeScene, selectScene]);

  const note = useMemo(() => getSceneNote(activeScene, data), [activeScene, data]);
  const currentCopy = sceneCopy[activeScene];
  const ActiveIcon = sceneList[activeScene].icon;
  const visibleSelectedItem =
    selectedItem?.scene === activeScene && selectedItem.generation === sceneGeneration
      ? selectedItem
      : null;
  const visibleHoveredItem =
    hoveredItem?.scene === activeScene && hoveredItem.generation === sceneGeneration
      ? hoveredItem
      : null;
  const activeItem = visibleSelectedItem ?? visibleHoveredItem;
  const activeNote: SceneNote = activeItem
    ? {
        value: activeItem.value,
        valueLabel: activeItem.valueLabel,
        summary: activeItem.summary,
        observations: activeItem.observations,
        progress: activeItem.progress,
        progressLabel: activeItem.progressLabel,
      }
    : note;
  const focusColor = activeItem?.color ?? sceneAccents[activeScene];
  const progress = Math.min(100, Math.max(0, activeNote.progress));

  return (
    <main className="dashboard-shell min-h-[100dvh]">
      <aside className="sidebar">
        <a className="brand-lockup" href="#overview" aria-label="Thăng Long — về đầu trang">
          <span className="brand-mark" aria-hidden="true">
            <ChartNoAxesCombined size={18} strokeWidth={1.6} />
          </span>
          <span className="brand-copy">
            <span className="brand-name">Thăng Long</span>
            <span className="brand-caption">HỌC TẬP · KHOA CNTT</span>
          </span>
        </a>

        <div className="sidebar-label">GÓC NHÌN DỮ LIỆU</div>
        <nav className="scene-navigation" aria-label="Chọn góc nhìn biểu đồ">
          {sceneList.map((item, index) => {
            const Icon = item.icon;
            const selected = index === activeScene;
            return (
              <button
                key={item.kind}
                className={`scene-nav-item${selected ? " scene-nav-item-active" : ""}`}
                onClick={() => selectScene(index)}
                aria-current={selected ? "page" : undefined}
                title={item.name}
                aria-label={`${item.kind}. ${item.name}`}
              >
                <span className="nav-icon"><Icon size={16} strokeWidth={1.65} /></span>
                <span className="nav-name">{item.name}</span>
                <span className="nav-key">{item.kind}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <div className="data-stamp">
            <span className="stamp-dot" />
            <span>DỮ LIỆU ĐÃ NẠP</span>
          </div>
          <p>{data.overview.total_records.toLocaleString("vi-VN")} bản ghi · {data.overview.total_students.toLocaleString("vi-VN")} sinh viên</p>
          <a href="#method-note" className="method-link">
            <CircleHelp size={14} />
            <span>Đọc lưu ý dữ liệu</span>
          </a>
        </div>
      </aside>

      <section className="main-pane" id="overview">
        <header className="topbar">
          <div className="breadcrumb">
            <span>KHOA CNTT</span>
            <span className="breadcrumb-slash">/</span>
            <span>TRƯỜNG ĐẠI HỌC THĂNG LONG</span>
          </div>
          <div className="topbar-meta">
            <span className="period-pill"><span className="period-dot" />{formatSemesterRange(data)}</span>
            <span className="keyboard-hint"><kbd>1</kbd>—<kbd>8</kbd><span>đổi cảnh</span></span>
          </div>
        </header>

        <div className="main-content">
          <section className="opening">
            <div className="opening-copy">
              <div className="eyebrow"><span className="eyebrow-rule" /> BẢN ĐỒ HỌC TẬP · 2022 — 2026</div>
              <h1>Kết quả học tập,<br /><em>nhìn từ nhiều góc.</em></h1>
              <p>
                Tám lát cắt từ dữ liệu sinh viên CNTT — từ học phần, thời gian học đến những tín hiệu cần theo dõi sớm.
              </p>
            </div>
            <div className="opening-aside">
              <div className="aside-orbit"><Orbit size={20} strokeWidth={1.4} /></div>
              <p className="aside-label">KHÁM PHÁ SA BÀN</p>
              <p className="aside-copy">Kéo để xoay · cuộn để thu phóng</p>
              <div className="aside-shortcut"><kbd>←</kbd><kbd>→</kbd><span>hoặc phím 1—8</span></div>
            </div>
          </section>

          <section className="kpi-grid" aria-label="Chỉ số tổng quan">
            <KPI
              icon={UsersRound}
              label="SINH VIÊN"
              value={data.overview.total_students.toLocaleString("vi-VN")}
              detail="Khoa Công nghệ thông tin"
              onClick={() => setActiveKpi(0)}
            />
            <KPI
              icon={Layers3}
              label="BẢN GHI"
              value={data.overview.total_records.toLocaleString("vi-VN")}
              detail="Kết quả học tập tổng hợp"
              onClick={() => setActiveKpi(1)}
            />
            <KPI
              icon={ChartNoAxesCombined}
              label="ĐIỂM TRUNG BÌNH"
              value={data.overview.avg_score_10.toFixed(2)}
              detail="Thang điểm 10"
              onClick={() => setActiveKpi(2)}
            />
            <KPI
              icon={ArrowUpRight}
              label="QUA MÔN"
              value={`${(data.overview.pass_rate * 100).toFixed(2)}%`}
              detail={`GPA hệ 4 trung bình ${data.overview.avg_gpa_4.toFixed(2)}`}
              onClick={() => setActiveKpi(3)}
              accent
            />
          </section>

          <div className="chart-section-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-rule" /> {sceneList[activeScene].kind} / 08 · PHÂN TÍCH</div>
              <h2>{currentCopy.title}</h2>
              <p>{currentCopy.subtitle}</p>
            </div>
            <div className="section-mark">
              <ActiveIcon size={19} strokeWidth={1.5} />
              <span>{sceneList[activeScene].kind} / 08</span>
            </div>
          </div>

          <section className="chart-layout" aria-label={currentCopy.title}>
            <motion.figure
              className="visual-pane glass"
              layout
              transition={{ type: "spring", stiffness: 220, damping: 26 }}
            >
              <div className="visual-header">
                <div className="visual-heading">
                  <span className="visual-index">{sceneList[activeScene].kind}</span>
                  <span>{sceneList[activeScene].shortName}</span>
                </div>
                <div className="orbit-hint"><MousePointer2 size={13} /><span>XOAY TỰ DO</span></div>
              </div>
              <div
                className="scene-canvas fine-grid"
                role="group"
                aria-label={`${currentCopy.title}. ${currentCopy.reading} Sử dụng biểu đồ điều hướng bên cạnh để xem dữ liệu chi tiết.`}
              >
                <div className="scene-motion-layer">
                  <SceneCanvas
                    data={data}
                    scene={activeScene}
                    generation={sceneGeneration}
                    autoRotate={autoRotate}
                    resetVersion={resetVersion}
                    onHoverChange={handleSceneHover}
                    selectedItem={visibleSelectedItem}
                    onSelectionChange={handleSceneSelection}
                  />
                </div>
                <div className="scene-hud-controls" role="group" aria-label="Điều khiển sa bàn 3D">
                  <button
                    type="button"
                    className={`hud-control${autoRotate ? " hud-control-active" : ""}`}
                    onClick={() => setAutoRotate((current) => !current)}
                    aria-pressed={autoRotate}
                  >
                    <RotateCw size={13} />
                    <span>Tự xoay</span>
                    <i className="hud-toggle" />
                  </button>
                  <button
                    type="button"
                    className="hud-control"
                    onClick={() => setResetVersion((current) => current + 1)}
                  >
                    <Focus size={13} />
                    <span>Đặt lại góc</span>
                  </button>
                </div>
                <div className="scene-legend" role="group" aria-label="Chú giải màu biểu đồ">
                  <span className="scene-legend-title">CHÚ GIẢI</span>
                  {sceneLegends[activeScene].map((item) => (
                    <span className="scene-legend-item" key={item.label}>
                      <i style={{ backgroundColor: item.color, color: item.color }} />
                      {item.label}
                    </span>
                  ))}
                </div>
                <div className="canvas-caption" aria-hidden="true">
                  <span><i className="caption-dot" /> TƯƠNG TÁC 3D</span>
                  <span>{sceneList[activeScene].kind} / 08</span>
                </div>
              </div>
              <figcaption className="visual-footer">
                <span><Orbit size={13} /> {currentCopy.reading}</span>
                <span>OrbitControls</span>
              </figcaption>
            </motion.figure>

            <motion.aside
              className="insight-rail"
              key={`insight-${activeScene}`}
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ type: "spring", stiffness: 190, damping: 23 }}
            >
              <div className="insight-top">
                <div className="eyebrow"><span className="eyebrow-rule" /> ĐIỂM ĐÁNG CHÚ Ý</div>
                <div className="insight-stat number" style={{ color: focusColor }}>{activeNote.value}</div>
                <div className="insight-stat-label">{activeNote.valueLabel}</div>
                <p className="insight-summary">{activeNote.summary}</p>
                <div className="insight-focus" style={{ borderColor: `${focusColor}55` }}>
                  <span className="insight-focus-badge" style={{ color: focusColor }}>
                    <i style={{ backgroundColor: focusColor }} />
                    {visibleSelectedItem ? "ĐÃ CHỌN" : visibleHoveredItem ? "ĐANG XEM" : "GÓC NHÌN"}
                  </span>
                  <strong>{activeItem?.title ?? sceneList[activeScene].shortName}</strong>
                  <span>{activeItem?.detail ?? activeNote.valueLabel}</span>
                </div>
                {visibleSelectedItem && (
                  <button
                    type="button"
                    className="insight-reset"
                    onClick={() => {
                      setSelectedItem(null);
                      setHoveredItem(null);
                    }}
                  >
                    Đặt lại mặc định
                  </button>
                )}
                <div className="insight-progress">
                  <div className="insight-progress-label">
                    <span>{activeNote.progressLabel}</span>
                    <strong className="number">{progress.toFixed(1)}%</strong>
                  </div>
                  <div
                    className="insight-progress-track"
                    role="progressbar"
                    aria-label={activeNote.progressLabel}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                  >
                    <span
                      style={{
                        width: `${progress}%`,
                        backgroundColor: focusColor,
                        color: focusColor,
                      }}
                    />
                  </div>
                </div>
              </div>
              <div className="observation-list">
                {activeNote.observations.map((item) => (
                  <div className="observation-row" key={`${item.label}-${item.value}`}>
                    <span>{item.label}</span>
                    <strong className="number">{item.value}</strong>
                  </div>
                ))}
              </div>
              {activeScene === 7 ? (
                <div className="recommendation-block">
                  <div className="recommendation-label"><TriangleAlert size={14} /> GỢI Ý CAN THIỆP</div>
                  <p>Ưu tiên rà soát GPA học kỳ 1, số buổi vắng và môn nợ; chủ động mời sinh viên trao đổi, sau đó kết nối cố vấn học tập phù hợp.</p>
                  <span className="recommendation-caveat">Gợi ý hành động, không phải kết luận nguyên nhân.</span>
                </div>
              ) : (
                <div className="note-source">
                  <span className="source-mark"><BookOpen size={13} /></span>
                  <span>Số liệu đọc trực tiếp từ tệp phân tích</span>
                </div>
              )}
              <div className="rail-bottom">
                <span className="rail-scene-count">{sceneList[activeScene].kind}<span>/ 08</span></span>
                <div className="rail-controls">
                  <button
                    className="round-control"
                    onClick={() => selectScene(activeScene - 1)}
                    disabled={activeScene === 0}
                    aria-label="Góc nhìn trước"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  <button
                    className="round-control round-control-next"
                    onClick={() => selectScene(activeScene + 1)}
                    disabled={activeScene === sceneList.length - 1}
                    aria-label="Góc nhìn tiếp theo"
                  >
                    <ArrowRight size={15} />
                  </button>
                </div>
              </div>
            </motion.aside>
          </section>

          <section className="scene-index glass" aria-label="Chọn một góc nhìn">
            <div className="scene-index-copy">
              <span className="eyebrow">CHUYỂN GÓC NHÌN</span>
              <span>Chọn lát cắt dữ liệu</span>
            </div>
            <div className="scene-index-buttons">
              {sceneList.map((scene, index) => (
                <button
                  key={scene.kind}
                  onClick={() => selectScene(index)}
                  className={`scene-index-button${activeScene === index ? " scene-index-button-active" : ""}`}
                  aria-label={`${scene.kind}. ${scene.name}`}
                  aria-pressed={activeScene === index}
                  title={scene.name}
                >
                  {scene.kind}
                </button>
              ))}
            </div>
            <span className="scene-index-caption">Phím tắt 1—8</span>
          </section>

          <section className="closing-row">
            <div className="closing-note" id="method-note">
              <div className="closing-icon"><CircleHelp size={17} strokeWidth={1.6} /></div>
              <div>
                <h3>Đọc số liệu với đúng ngữ cảnh</h3>
                <p>
                  Tương quan và importance cho thấy tín hiệu thống kê, không khẳng định quan hệ nhân quả. {data.overview.early_warning_count} sinh viên nguy cơ cao (p ≥ 70%) thuộc nhóm K33–K35 đã học từ 4 học kỳ trở lên; không tính trên toàn bộ {data.overview.total_students.toLocaleString("vi-VN")} sinh viên.
                </p>
              </div>
            </div>
            <div className="dataset-credit">
              <span>NGUỒN DỮ LIỆU</span>
              <code>public/data/tlu_analytics.json</code>
              <span className="dataset-scope">{data.by_semester.length} học kỳ · {data.by_major.length} ngành · {data.top10_fail.length} học phần</span>
            </div>
          </section>

          <footer className="page-footer">
            <span>PHÂN TÍCH KẾT QUẢ HỌC TẬP · KHOA CNTT</span>
            <span>TRƯỜNG ĐẠI HỌC THĂNG LONG</span>
          </footer>
        </div>
      </section>
      <AnimatePresence>
        {activeKpi !== null && (
          <KpiDetailDrawer
            key={activeKpi}
            index={activeKpi}
            data={data}
            onClose={closeKpiDrawer}
            onNavigate={navigateFromKpi}
          />
        )}
      </AnimatePresence>
    </main>
  );
}
