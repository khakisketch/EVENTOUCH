import { redirect } from "next/navigation";
import { consolePageHref } from "../../../../console-navigation";

// 옛 「문자 발송 대기 목록」 주소: 예약은 보낸 내역의 맨 위 「보낼 예정」에 있다.
export default async function ConsoleMessageScheduledPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(consolePageHref("messages", id) ?? "/console");
}
