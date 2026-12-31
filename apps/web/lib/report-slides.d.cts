import type { ShapeId } from "./slide-shapes.cjs";

export type SlideImageRef = { fileId: string; name: string; width?: number; height?: number };
export type SlideField = { key: string; label: string; max: number; box: boolean; initial: string };
export type SlideKindDef = {
  label: string; section: string; subtitle: string; description: string;
  fields: SlideField[];
  images: { max: number; labels?: string[]; evidence?: string; captions?: boolean };
  table?: { rows: number; header: string[] };
  review?: { header: string[] };
};
export type ElementStyle = {
  size?: number; weight?: number; align?: "left" | "center" | "right"; valign?: "top" | "middle" | "bottom";
  color?: string; fill?: string; line?: string; lineWidth?: number; pad?: number; italic?: boolean;
  /** 줄 간격(글자 크기의 몇 배). 없으면 LEADING.default. */
  leading?: number;
  /** 장면(scene) 요소만: 0.05~1. */
  opacity?: number;
};
/** 사진 칸 안에서 보일 곳: x·y는 object-position 퍼센트, zoom은 칸을 꼭 채운 크기의 몇 배(1~PHOTO_ZOOM_MAX). */
export type PhotoFocus = { x: number; y: number; zoom: number };
export type ReportElement = {
  id: string;
  /** `live` 는 전광판 장면만: 화면이 스스로 채우는 요소(참가자 QR·현재 시간·장소 이름·행사 로고). */
  kind: "text" | "image" | "shape" | "live";
  x: number; y: number; w: number; h: number; z: number;
  text?: string;
  style?: ElementStyle;
  imageRef?: SlideImageRef | null;
  asset?: string;
  fit?: "cover" | "contain";
  /** 없으면 가운데. 다른 사진으로 바꾸면 함께 지운다. */
  focus?: PhotoFocus;
  label?: string;
  alt?: string;
  shape?: ShapeId;
  live?: "qr" | "clock" | "venue" | "logo";
};
// Stored slide (2026-12-21 owner: 보고서 전체 자유 편집). Fixed-slot fields only
// exist on reports saved before that decision and are converted on read.
export type ReportSlide = {
  id: string;
  kind: string;
  background?: string;
  elements?: ReportElement[];
  texts?: Record<string, string>;
  images?: Array<SlideImageRef | null>;
  captions?: string[];
  rows?: string[][];
  reviewRows?: Record<string, [string, string]>;
};
export type TemplateSlide = {
  id: string;
  kind: string;
  texts: Record<string, string>;
  images: Array<SlideImageRef | null>;
  captions?: string[];
  rows?: string[][];
  reviewRows?: Record<string, [string, string]>;
};
export type DataFigures = {
  satisfaction: Array<{ key: string; label: string; count: number | null; dots: number }>;
  respondents: number | null;
  stats: Array<{ label: string; value: number | null }>;
  booths: Array<{ name: string; used: number | null; capacity: number | null }>;
  boothsKnown: boolean;
};

export const MAX_ELEMENTS: number;
export const MAX_DECK_ELEMENTS: number;
export const ELEMENT_TEXT_MAX: number;
export const ELEMENT_KINDS: readonly string[];
export const SHAPES: readonly ShapeId[];
export const FITS: readonly string[];
export const PHOTO_ZOOM_MAX: number;
export const ALIGNS: readonly string[];
export const VALIGNS: readonly string[];
export const WEIGHTS: readonly number[];
export const FONT_SIZE: { min: number; max: number; default: number };
export const LEADING: { min: number; max: number; default: number };
export const MIN_BOX_PCT: number;
export const ASSET_URLS: Record<string, string>;
export const PALETTE: readonly string[];
export const REPORT_BRAND_COLOR: string;
export const RATIOS: readonly string[];
export const DEFAULT_RATIO: string;
export const MAX_SLIDES: number;
export const SHORT_MAX: number;
export const BOX_MAX: number;
export const CELL_MAX: number;
export const CAPTION_MAX: number;
export const ID_MAX: number;
export const CANVAS: Record<string, { width: number; height: number }>;
export const PAGE_SIZE: Record<string, string>;
export const PROGRAM_GROUP: string;
export const KINDS: Record<string, SlideKindDef>;
export const KIND_IDS: readonly string[];
export const DEFAULT_ORDER: readonly string[];
export const EVIDENCE_KEYS: readonly string[];
export const SATISFACTION_LEVELS: readonly { key: string; label: string }[];
export const BACK_COPY: { subtitle: string };
export function newSlideId(): string;
export function imageCount(kind: string): number;
export function isProgramGroup(kind: string): boolean;
export function blankSlide(kind: string, id?: string): TemplateSlide;
export function imageRef(photo: unknown): SlideImageRef | null;
export function formatKoreanDate(value: unknown): string;
export function formatDotDate(iso: unknown): string;
export function snapshotEvidence(snapshot: unknown, section: string): SlideImageRef[];
export function snapshotEvidenceRefs(snapshot: unknown): Map<string, SlideImageRef>;
export function buildTemplateSlides(snapshot: unknown, options?: { createdAt?: string; eventName?: string }): TemplateSlide[];
export function reviewTargets(slides: unknown): Array<{ id: string; label: string }>;
export function dataSlideFigures(snapshot: unknown): DataFigures;

export const ADD_KINDS: readonly string[];
export const ADD_KIND_HINTS: Readonly<Record<string, string>>;
export const ALT_MAX: number;
