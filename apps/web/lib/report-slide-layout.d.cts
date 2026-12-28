import type { ReportElement, ReportSlide, SlideImageRef, TemplateSlide } from "./report-slides.cjs";

export type LayoutContext = { snapshot?: unknown; slides?: Array<ReportSlide | TemplateSlide>; ratio?: string };
export function layoutElements(slide: TemplateSlide, context?: LayoutContext): ReportElement[];
export function toElementSlide(slide: TemplateSlide, context?: LayoutContext): ReportSlide;
export function ensureElements(slides: unknown, snapshot: unknown, options?: { ratio?: string }): ReportSlide[];
export function buildDefaultSlides(snapshot: unknown, options?: { createdAt?: string; eventName?: string; ratio?: string }): ReportSlide[];
export function buildDefaultSlide(kind: string, snapshot: unknown, options?: { id?: string; createdAt?: string; eventName?: string; ratio?: string; slides?: unknown[] }): ReportSlide;
export function newBlankSlide(id?: string): ReportSlide;
export function hasElements(slide: unknown): boolean;
export function gridCells(count: number, area: number[], options?: { square?: boolean; wide?: boolean }): number[][];
export function photoCells(kind: string, count: number, ratio?: string, full?: boolean): Array<{ photo: number[]; caption: number[] | null }>;
export function photoSlide(kind: string, id: string, options?: { snapshot?: unknown; ratio?: string }): ReportSlide;
export type { SlideImageRef };
