import type { ReportSlide, SlideImageRef } from "./report-slides.cjs";

export type SitePhotos = Record<string, SlideImageRef[]>;
export const PHOTOS_PER_SLIDE: number;
export function sectionOf(kind: string): string | null;
export function groupSitePhotos(records: unknown): SitePhotos;
export function sitePhotoMap(evidence: SitePhotos): Record<string, string>;
export function placedSitePhotos(report: unknown): Record<string, string>;
export function placeSitePhotos(slides: ReportSlide[], evidence: SitePhotos, placed?: Record<string, string>, options?: { snapshot?: unknown; ratio?: string }): { slides: ReportSlide[]; left: number };
export function putPhotos(slide: ReportSlide, refs: SlideImageRef[]): { slide: ReportSlide; left: number };
export function rememberSitePhotos(slides: ReportSlide[], evidence: SitePhotos, placed: Record<string, string>): Record<string, string>;
