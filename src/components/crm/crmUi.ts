import { useEffect, useRef } from 'react';
import type { CustomerTransferAction, CustomerTransferStatus } from '../../domain/customerTransfers';
import type { Language } from '../../domain/types';

export const crmInputClass = 'block w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

export function customerRequestStatus(status: CustomerTransferStatus, lang: Language): string {
  const labels: Record<CustomerTransferStatus, [string, string]> = {
    WAITING_CONSENT: ['Chờ Sales xác nhận', 'Awaiting Sales consent'],
    PENDING_APPROVAL: ['Chờ quản lý duyệt', 'Awaiting manager approval'],
    APPROVED: ['Đã hoàn tất', 'Completed'],
    REJECTED: ['Đã từ chối', 'Rejected'],
    CANCELLED: ['Đã hủy', 'Cancelled'],
    STALE: ['Dữ liệu đã thay đổi', 'Customer data changed'],
  };
  return labels[status][lang === 'vi' ? 0 : 1];
}

export function customerRequestAction(action: CustomerTransferAction, lang: Language): string {
  const labels: Record<CustomerTransferAction, [string, string]> = {
    ACCEPT: ['Đồng ý yêu cầu', 'Consent to request'],
    REJECT: ['Từ chối', 'Reject'],
    CANCEL: ['Hủy yêu cầu', 'Cancel request'],
    APPROVE: ['Duyệt & thực hiện', 'Approve & apply'],
  };
  return labels[action][lang === 'vi' ? 0 : 1];
}

export function crmErrorText(error: unknown, lang: Language): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const messages: Record<string, [string, string]> = {
    AUTH_SESSION_CHANGED: ['Phiên đăng nhập đã thay đổi. Hãy mở lại yêu cầu.', 'Your session changed. Reopen the request.'],
    AUTH_REQUIRED: ['Vui lòng đăng nhập tài khoản công ty.', 'Sign in with your company account.'],
    CRM_WRITE_FORBIDDEN: ['Bạn không có quyền cập nhật CRM.', 'You do not have permission to update CRM.'],
    CUSTOMER_SCOPE_FORBIDDEN: ['Khách hàng nằm ngoài phạm vi hiện tại của bạn.', 'This account is outside your current access scope.'],
    MEMBERSHIP_INACTIVE: ['Tài khoản chưa hoạt động hoặc đã bị khóa. Vui lòng liên hệ Admin.', 'Your account is inactive or locked. Contact an administrator.'],
    LOCAL_CHANGES_PENDING: ['Khách hàng còn thay đổi chưa đồng bộ. Hãy chờ lưu xong rồi thử lại.', 'The account has unsaved changes. Wait for synchronization and try again.'],
    CUSTOMER_OWNER_INACTIVE: ['Người phụ trách không còn hoạt động. Kiểm tra lại Sales nhận khách.', 'The owner is no longer active. Review the receiving Sales.'],
    FORBIDDEN: ['Thao tác vượt quá phạm vi quyền hiện tại.', 'This action is outside your current access scope.'],
    SERVICE_UNAVAILABLE: ['Dịch vụ CRM tạm chưa sẵn sàng. Vui lòng thử lại.', 'CRM is temporarily unavailable. Please try again.'],
  };
  if (messages[code]) return messages[code][lang === 'vi' ? 0 : 1];
  if (/MIGRATION_REQUIRED/.test(code)) return lang === 'vi'
    ? 'Danh mục MST chưa được đối soát. Admin cần hoàn tất chuyển đổi dữ liệu trước khi dùng chức năng này.'
    : 'The tax identity registry needs a reviewed data migration before this feature can be used. Contact an administrator.';
  if (/DUPLICATE|TAX_CONFLICT/.test(code)) return lang === 'vi'
    ? 'Mã số thuế đã có trong CRM. Kiểm tra khách hàng hiện có hoặc gửi yêu cầu chuyển phụ trách.'
    : 'This tax ID already exists in CRM. Review the existing account or request an ownership transfer.';
  if (/INVALID_COUNTRY/.test(code)) return lang === 'vi'
    ? 'Nhập mã quốc gia gồm hai chữ cái, ví dụ VN hoặc SG.' : 'Enter a two-letter country code, such as VN or SG.';
  if (/INVALID_TAX/.test(code)) return lang === 'vi'
    ? 'Mã số thuế cần có 4–32 chữ hoặc số sau khi bỏ dấu cách, dấu chấm và gạch nối.'
    : 'Tax ID must contain 4–32 letters or digits after spaces, dots and hyphens are removed.';
  if (/STALE|REVISION|CONFLICT/.test(code)) return lang === 'vi'
    ? 'Dữ liệu đã thay đổi. Tải lại và kiểm tra thông tin trước khi thao tác tiếp.'
    : 'The data changed. Refresh and review the current details before continuing.';
  if (/NOT_READY|NOT_ENABLED/.test(code)) return lang === 'vi'
    ? 'Quản lý MST chưa sẵn sàng trên hệ thống. Vui lòng liên hệ Admin.'
    : 'Tax identity management is not ready on this workspace. Contact an administrator.';
  return error instanceof Error && error.message
    ? error.message.slice(0, 400)
    : lang === 'vi' ? 'Không thể hoàn tất thao tác. Vui lòng thử lại.' : 'Unable to complete the action. Please try again.';
}

/** Dialog-specific keyboard handling; the shared modal keeps its existing behavior. */
export function useCrmDialogFocus(open: boolean, onClose: () => void) {
  const contentRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = () => contentRef.current?.closest<HTMLElement>('[role="dialog"]');
    const focusable = () => Array.from(dialog()?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]',
    ) || []).filter((element) => element.getClientRects().length > 0);
    const focusTimer = window.setTimeout(() => focusable()[0]?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      const current = dialog();
      if (!current || !current.contains(document.activeElement)) return;
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation(); closeRef.current();
      } else if (event.key === 'Tab') {
        const items = focusable();
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault(); items.at(-1)?.focus();
        } else if (!event.shiftKey && document.activeElement === items.at(-1)) {
          event.preventDefault(); items[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);
  return contentRef;
}
