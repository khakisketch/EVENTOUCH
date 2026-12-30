import type { Metadata } from "next";
import DocumentPage, { Faq, Note, type DocumentSection } from "../ui/DocumentPage";
import { SUPPORT_EMAIL, supportMailto } from "../../lib/support-contact";

export const metadata: Metadata = {
  title: "도움말·문의 · EVENTOUCH",
  description: "행사 운영자를 위한 준비 순서, 당일 입장, 메시지, 마감 안내와 자주 묻는 질문입니다.",
};

// Operator and staff help. Plain steps with the real menu names; nothing here
// is a promise the screens do not keep. Attendees are pointed to their event's
// own contact, not to this page.
const SECTIONS: readonly DocumentSection[] = [
  {
    id: "prepare",
    title: "행사 준비 순서",
    body: (
      <>
        <p>행사를 만든 뒤 왼쪽 메뉴에서 차례로 준비합니다. &ldquo;행사 홈&rdquo;의 할 일이 아직 남은 것을 알려 줍니다.</p>
        <ol>
          <li><strong>새 행사 만들기.</strong> 행사 목록에서 만듭니다. 한 화면에 한 가지씩 물어보고, 마지막에 참가 신청을 바로 열지 고릅니다. 지난 행사를 복사할 수도 있습니다.</li>
          <li><strong>행사 설정.</strong> 행사 이름과 날짜, 화면 꾸미기, 일정, 행사장 정보, 공지사항이 있습니다. 여기서 정한 것이 참가자 휴대폰과 TV에 나옵니다.</li>
          <li><strong>참가자 등록 &rsaquo; 양식 설정.</strong> 신청할 때 물어볼 것을 정하고 참가 신청을 엽니다. 정원, 연락처 인증, 확정 방식, 문의처도 신청을 열 때 정합니다.</li>
          <li><strong>참가자 등록 &rsaquo; 참가자 명단.</strong> 신청한 사람을 확인하고 승인합니다. 이미 명단 파일이 있으면 &ldquo;명단 가져오기&rdquo;로 한 번에 등록합니다.</li>
          <li><strong>입장·퇴장.</strong> &ldquo;출입구 설정&rdquo;에서 입장을 받을 곳을 만듭니다.</li>
          <li><strong>이벤트.</strong> &ldquo;이벤트 진행&rdquo;에서 퀴즈, 추첨, 투표, Q&amp;A, 만족도 평가를 만들어 둡니다.</li>
          <li><strong>부스 설정.</strong> 부스 방문 스탬프를 쓰는 행사만 준비합니다. 부스마다 참가자가 직접 찍을지, 스탭이 확인할지 정합니다.</li>
          <li><strong>문자·알림톡.</strong> 자주 보낼 문구를 &ldquo;템플릿 설정&rdquo;에 만들어 두고 &ldquo;메시지 보내기&rdquo;에서 골라 보냅니다.</li>
        </ol>
      </>
    ),
  },
  {
    id: "onsite",
    title: "당일 입장",
    body: (
      <>
        <p>당일에는 왼쪽 메뉴의 &ldquo;입장·퇴장&rdquo;을 씁니다. 누르면 바로 QR을 찍는 화면이고, 위쪽에서 입장과 퇴장을 바꿉니다. 입장한 인원은 &ldquo;행사 홈&rdquo;에서도 봅니다.</p>
        <ul>
          <li>참가자는 안내판 QR로 접수하거나 티켓 QR을 보여 줍니다. 노트북에서는 연결한 USB 스캐너로, 휴대폰에서는 카메라로 찍습니다. 결과가 화면에 바로 나옵니다.</li>
          <li>안내판은 &ldquo;입장·퇴장&rdquo;의 &ldquo;출입구 설정&rdquo;에서 &ldquo;안내판 인쇄&rdquo;로 뽑습니다. 입장과 퇴장 출입구를 따로 뽑습니다.</li>
          <li>스캔이 안 되면 &ldquo;코드 입력&rdquo;으로 티켓 코드를 넣거나 &ldquo;명단에서 찾기&rdquo;로 이름을 찾아 처리합니다.</li>
          <li>이미 입장한 참가자를 다시 스캔하면 &ldquo;이미 입장했습니다&rdquo;로 알려 줍니다. 입장 기록이 겹치지 않습니다.</li>
          <li>취소된 신청의 티켓은 입장 처리가 되지 않습니다.</li>
        </ul>
      </>
    ),
  },
  {
    id: "screens",
    title: "이벤트와 행사장 TV",
    body: (
      <>
        <p>이벤트를 만들면 이어서 어느 화면에 띄울지 묻습니다. 띄운 뒤에는 같은 자리에서 진행하고 내립니다. 공지사항과 입장·퇴장도 각 화면의 &ldquo;화면에 띄우기&rdquo;로 띄웁니다.</p>
        <ul>
          <li><strong>TV 연결.</strong> &ldquo;어느 화면에 띄울까요?&rdquo;에서 &ldquo;TV 연결&rdquo;을 누릅니다. TV의 인터넷 브라우저로 안내된 주소를 열면 번호 6자리가 나오고, 그 번호를 넣으면 연결됩니다. 브라우저가 없는 TV나 빔프로젝터는 노트북을 연결해 같은 주소를 엽니다.</li>
          <li><strong>TV 앞에서 돌리고 멈추기.</strong> 추첨은 TV를 연 컴퓨터에서 스페이스 키를 누르면 돌아가고, 한 번 더 누르면 멈춥니다. 룰렛은 화면의 &ldquo;돌리기&rdquo;나 스페이스 키로 돌립니다. 발표용 리모컨으로도 됩니다.</li>
          <li><strong>내리기.</strong> 진행하던 자리에서 &ldquo;내리기&rdquo;를 누릅니다. 공지사항을 TV에서 내려도 참가자 휴대폰에는 그대로 남습니다.</li>
          <li><strong>가지고 있는 PPT로 화면 만들기.</strong> &ldquo;이벤트 만들기&rdquo;에서 &ldquo;직접 꾸민 화면&rdquo;을 고르고 &ldquo;PPT나 그림으로 만들기&rdquo;를 누릅니다. PPT와 PDF는 한 쪽이, 그림은 한 장이 화면 하나가 됩니다. 캔바와 미리캔버스에서 내려받은 파일도 됩니다. PPT가 조금 다르게 보이면 PowerPoint에서 PDF로 저장해 올립니다. PDF는 그대로 나옵니다.</li>
          <li><strong>화면 꾸미기.</strong> 이벤트 카드의 &ldquo;⋯&rdquo;에서 &ldquo;화면 꾸미기&rdquo;를 누르면 그 이벤트의 배경, 글자색, 안내 글을 바꿉니다. 룰렛은 돌림판 색도 바꿀 수 있고, 참가자 휴대폰에도 같은 모습으로 나옵니다.</li>
          <li><strong>경품 지급.</strong> 추첨에서 당첨된 사람은 &ldquo;이벤트&rdquo;의 &ldquo;경품 지급&rdquo;에 모입니다. 당첨된 사람의 휴대폰에는 행사장 화면이 이름을 보여 준 다음 축하 창이 뜨고, 받은 상품과 받는 방법이 나옵니다. &ldquo;티켓 QR 찍기&rdquo;로 참가자의 티켓 QR을 찍으면 받을 경품이 바로 나옵니다. 경품을 건네고 &ldquo;수령 처리&rdquo;를 누릅니다.</li>
        </ul>
      </>
    ),
  },
  {
    id: "messages",
    title: "문자·알림톡 보내기",
    body: (
      <>
        <p>&ldquo;문자·알림톡&rdquo;에서 &ldquo;메시지 보내기&rdquo;를 누르면 무엇으로, 어떤 내용을, 누구에게, 언제 보낼지 하나씩 묻습니다. 마지막에 받는 사람 수와 내용을 한 번 더 보여 줍니다. &ldquo;템플릿 설정&rdquo;에서 켜 둔 문구만 고를 수 있습니다.</p>
        <ul>
          <li>발송 연결이 되어 있지 않으면 보내는 창에 안내가 나오고, 실제 문자는 가지 않은 채 연습 기록만 남습니다. 이 기록에는 &ldquo;연습&rdquo;이라고 표시됩니다.</li>
          <li>발송을 요청한 것과 받는 사람에게 도착한 것은 다릅니다. &ldquo;보낸 내역&rdquo;에서 도착했는지, 실패했다면 왜인지 확인합니다.</li>
          <li>알림톡은 카카오 채널까지 연결해야 보낼 수 있습니다. 연결되지 않았으면 보내는 창에서 알려 주고, &ldquo;카카오 채널 연결하기&rdquo;를 누르면 &ldquo;팀·권한&rdquo;의 &ldquo;연동·활동&rdquo;으로 갑니다.</li>
          <li>예약한 뒤 행사 날짜를 바꾸면, 아직 보내지 않은 행사 기준 예약은 새 날짜에 맞춰 다시 계산됩니다. 새 시각이 이미 지났다면 보내지 않고 취소합니다.</li>
          <li>문자 요금은 행사 대행사가 부담하며, 이 서비스에는 결제 기능이 없습니다.</li>
        </ul>
      </>
    ),
  },
  {
    id: "close",
    title: "마감과 보고서",
    body: (
      <>
        <p>행사가 끝나면 &ldquo;행사 홈&rdquo;의 진행 단계에서 &ldquo;종료&rdquo;를 누릅니다. 아직 남은 신청, 진행 중인 이벤트, 만족도 평가를 하나씩 물어보고 이어서 보고서를 만듭니다.</p>
        <ul>
          <li><strong>결과 보고서.</strong> 입장률과 참여 결과를 모은 슬라이드 보고서를 만들고, 글과 사진을 고친 뒤 PDF로 저장합니다. 회색 사진 칸을 누르면 사진을 올릴 수 있고, 고른 글이나 사진은 Del 키로 지웁니다. 숫자는 만든 시점 그대로 남습니다.</li>
          <li><strong>가지고 있는 PPT를 보고서에 넣기.</strong> 보고서에서 &ldquo;슬라이드 추가&rdquo;를 누르고 &ldquo;가지고 있는 PPT·그림&rdquo;을 고릅니다. PPT에 적힌 글은 넣은 뒤에 바로 고칠 수 있고, 도형과 사진은 그림으로 들어갑니다. PDF와 사진은 글까지 그림이라 고칠 수 없습니다. 이 일은 컴퓨터나 태블릿에서 합니다.</li>
          <li><strong>현장 사진.</strong> 우리가 찍은 사진을 구역별로 올립니다. 작성 중인 보고서의 그 구역 슬라이드에도 들어갑니다.</li>
          <li><strong>통계.</strong> 기간을 골라 신청과 입장 숫자를 보고, 출입 기록을 엑셀로 내려받습니다.</li>
        </ul>
        <Note>
          <p>참가자 개인정보를 얼마나 보관하고 언제 지울지는 행사의 동의 안내에 적힌 대로 주최 측이 정합니다. 시스템이 기한이 지났다고 자동으로 지우지는 않습니다. 자세한 내용은 개인정보처리방침을 확인하세요.</p>
        </Note>
      </>
    ),
  },
  {
    id: "faq",
    title: "자주 묻는 질문",
    body: (
      <>
        <Faq question="참가자가 티켓을 잃어버렸어요">
          <p>신청한 기기의 같은 브라우저에서는 신청 화면의 &ldquo;내 티켓 열기&rdquo;로 다시 열 수 있습니다. 다른 기기나 시크릿 창에서는 열리지 않습니다.</p>
          <p>문자를 보낼 수 있는 행사라면 &ldquo;내 티켓 찾기&rdquo;에서 신청한 연락처로 인증해 다시 연결할 수 있습니다. 문자를 보낼 수 없는 행사는 이 방법이 막혀 있고, 참가자는 행사 주최 측에 문의하게 됩니다. 그래서 &ldquo;양식 설정&rdquo;에 참가자 문의처를 꼭 적어 두세요.</p>
          <p>운영자는 참가자 명단의 참가자 상세에서 &ldquo;티켓 재발급&rdquo;으로 새 티켓을 발급해 전달할 수 있습니다. 재발급하면 이전 티켓은 쓸 수 없습니다. 당일에는 운영자가 &ldquo;명단에서 찾기&rdquo;로 이름을 검색해 입장 처리할 수도 있습니다.</p>
        </Faq>
        <Faq question="문자가 안 가요">
          <p>발송 연결이 되어 있지 않으면 &ldquo;메시지 보내기&rdquo; 창에 안내가 나오고 실제 문자는 가지 않습니다. 연습 기록만 남습니다. 발송 연결은 조직 소유자가 &ldquo;팀·권한&rdquo;의 &ldquo;연동·활동&rdquo;에서 합니다.</p>
          <p>연결되어 있는데 도착하지 않았다면 &ldquo;보낸 내역&rdquo;에서 그 메시지를 누르세요. 받는 사람마다 도착했는지, 실패했다면 왜인지 나옵니다. &ldquo;확인 필요&rdquo;이면 다시 보내기 전에 먼저 결과를 확인하세요. 같은 문자가 두 번 갈 수 있습니다.</p>
          <p>참가자의 인증번호 문자도 같은 발송 연결을 씁니다. 연결이 없으면 참가자 화면이 인증을 쓸 수 없다고 안내합니다.</p>
        </Faq>
        <Faq question="사진이 안 올라가요">
          <p>PNG, JPG, WebP 파일만 올릴 수 있습니다. 큰 사진은 자동으로 줄여서 올립니다. 그래도 올라가지 않으면 이유가 화면에 나옵니다.</p>
          <p>참가자 사진은 운영자가 &ldquo;사진·게시글&rdquo;에서 승인한 뒤에 참가자 휴대폰의 &ldquo;프로그램&rdquo;에 나옵니다.</p>
        </Faq>
        <Faq question="스캔이 안 돼요">
          <p>브라우저가 카메라 사용을 막았는지 먼저 확인하세요. 주소창 옆의 사이트 설정에서 카메라를 허용한 뒤 다시 시도합니다. 다른 앱이 카메라를 쓰고 있어도 열리지 않습니다.</p>
          <p>QR이 흐리거나 화면이 어두우면 참가자 화면 밝기를 올리고 가까이에서 비추세요. 그래도 안 되면 &ldquo;코드 입력&rdquo;으로 티켓 코드를 입력하거나 &ldquo;명단에서 찾기&rdquo;로 이름을 검색합니다.</p>
          <p>스캔 결과가 &ldquo;처리되지 않았습니다&rdquo;로 나오면 신청 취소나 재발급으로 무효가 된 티켓이거나 아직 승인되지 않은 신청일 수 있습니다. 참가자 명단에서 상태를 확인하세요.</p>
        </Faq>
        <Faq question="참가자가 자기 정보를 지워 달라고 해요">
          <p>참가자의 요청은 행사 주최 측이 처리합니다. 참가자 상세의 &ldquo;개인정보 삭제&rdquo;를 사용하면 이름과 연락처 등을 지우고 티켓을 쓸 수 없게 합니다. 되돌릴 수 없으므로 참가자 이름을 입력해 확인한 뒤 진행합니다.</p>
        </Faq>
      </>
    ),
  },
  {
    id: "contact",
    title: "문의하기",
    body: (
      <>
        <p>도움말로 해결되지 않으면 <a href={supportMailto("EVENTOUCH 문의")}>{SUPPORT_EMAIL}</a>로 보내 주세요. 행사 이름, 어느 화면에서 무엇을 했는지, 화면에 나온 문구를 함께 적어 주시면 빨리 확인할 수 있습니다.</p>
        <p>참가자가 문의하는 곳은 이 주소가 아니라 각 행사의 참가자 문의처입니다.</p>
      </>
    ),
  },
];

export default function HelpPage() {
  return (
    <DocumentPage
      current="help"
      title="도움말·문의"
      lead={<p>행사 운영자를 위한 안내입니다. 화면 이름은 실제 메뉴 이름과 같습니다.</p>}
      sections={SECTIONS}
    />
  );
}
