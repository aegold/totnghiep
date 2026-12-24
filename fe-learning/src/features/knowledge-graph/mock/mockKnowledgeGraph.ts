import type {
  KnowledgeNodeData,
  KnowledgeNodeStatus,
  RelatedLesson,
} from '@/features/knowledge-graph/types';

type Seed = [id: string, title: string, topic: string, prereqs: string[], score: number];

const SEEDS: readonly Seed[] = [
  // ---- Toán học THPT ----
  ['toan-1', 'Khảo sát Hàm số & Đạo hàm', 'Toán học THPT', [], 88],
  ['toan-2', 'Hàm số Mũ & Logarit', 'Toán học THPT', ['toan-1'], 64],
  ['toan-3', 'Nguyên hàm & Tích phân', 'Toán học THPT', ['toan-1'], 0],
  ['toan-4', 'Hình học Không gian Oxyz', 'Toán học THPT', ['toan-2', 'toan-3'], 0],

  // ---- Vật lý 12 THPT ----
  ['ly-1', 'Dao động điều hòa & Con lắc', 'Vật lý 12 THPT', [], 82],
  ['ly-2', 'Sóng cơ & Giao thoa sóng', 'Vật lý 12 THPT', ['ly-1'], 55],
  ['ly-3', 'Dòng điện xoay chiều RLC', 'Vật lý 12 THPT', ['ly-1'], 0],
  ['ly-4', 'Sóng ánh sáng & Lượng tử', 'Vật lý 12 THPT', ['ly-2'], 0],

  // ---- Hóa học THPT ----
  ['hoa-1', 'Este - Lipit & Xà phòng hóa', 'Hóa học THPT', [], 70],
  ['hoa-2', 'Cacbohidrat (Glucozo - Tinh bột)', 'Hóa học THPT', ['hoa-1'], 0],
  ['hoa-3', 'Amin, Amino axit & Polime', 'Hóa học THPT', ['hoa-2'], 0],
  ['hoa-4', 'Đại cương Kim loại & Điện hóa', 'Hóa học THPT', [], 85],

  // ---- Tiếng Anh THPT ----
  ['anh-1', 'Các thì & Sự phối hợp thì', 'Tiếng Anh THPT', [], 90],
  ['anh-2', 'Câu điều kiện & Đảo ngữ', 'Tiếng Anh THPT', ['anh-1'], 75],
  ['anh-3', 'Mệnh đề quan hệ & Rút gọn', 'Tiếng Anh THPT', ['anh-1'], 0],
  ['anh-4', 'Cụm động từ & Đọc hiểu THPT', 'Tiếng Anh THPT', ['anh-2', 'anh-3'], 0],
];

const toStatus = (score: number, prereqs: readonly string[]): KnowledgeNodeStatus => {
  if (score >= 80) return 'MASTERED';
  if (prereqs.length === 0 && score > 0) return 'IN_PROGRESS';
  return prereqs.length === 0 ? 'IN_PROGRESS' : 'LOCKED';
};

export const MOCK_KNOWLEDGE_NODES: KnowledgeNodeData[] = SEEDS.map(
  ([id, title, topic, prerequisites, masteryScore]) => ({
    id,
    title,
    description: `Chuyên đề trọng tâm ôn thi THPT Quốc gia thuộc môn ${topic}: ${title}.`,
    status: toStatus(masteryScore, prerequisites),
    masteryScore,
    prerequisites,
    relatedLessonCount: 2,
    topic,
  }),
);

export const MOCK_PREREQUISITE_EDGES: { source: string; target: string }[] =
  MOCK_KNOWLEDGE_NODES.flatMap((node) =>
    node.prerequisites.map((prerequisiteId) => ({
      source: prerequisiteId,
      target: node.id,
    })),
  );

export const MOCK_LESSONS_BY_NODE: Record<string, RelatedLesson[]> = {};
