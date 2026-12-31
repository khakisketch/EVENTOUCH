import type { Metadata } from "next";
import TvWall from "./TvWall";

export const metadata: Metadata = { title: "라이브 화면 · EVENTOUCH" };

// 라이브 화면: 모든 TV에 지금 나오는 것을 메뉴 없는 창 하나에서 본다. 「이벤트 진행」의 「라이브 화면」이 새 창으로 연다.
export default async function TvWallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TvWall eventId={id} />;
}
