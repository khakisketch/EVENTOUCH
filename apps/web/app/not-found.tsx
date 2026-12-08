import type { Metadata } from "next";
import NotFoundSheet from "./ui/NotFoundSheet";
import ProductLink from "./ui/ProductLink";

export const metadata: Metadata = { title: "페이지를 찾을 수 없습니다 · EVENTOUCH" };

// Any address the product does not serve (console sub-paths included): say so in
// the product's language and offer the one way back that always exists. "/" is
// role-aware already: it sends a signed-in operator to the console and staff to
// their hub, and shows everyone else the landing page.
export default function NotFound() {
  return (
    <NotFoundSheet label="페이지 없음" title="페이지를 찾을 수 없습니다" home="/">
      <p>주소가 바뀌었거나 없는 화면입니다. 주소를 다시 확인하거나 아래에서 처음 화면으로 돌아가세요.</p>
      <p>
        <ProductLink variant="primary" href="/">처음으로</ProductLink>
      </p>
    </NotFoundSheet>
  );
}
