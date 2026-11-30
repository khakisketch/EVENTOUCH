"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { commandIdForKey } from "./command-id";
import { readGuestReceipts, writeGuestReceipts, type GuestReceiptPointer } from "./receipt-recovery";

// The tab-local receipt pointers an attendee screen keeps for a write whose
// answer may have been lost. Home and 참여하기 write to the same storage key, so
// both read, remember and forget through this one hook. Only the pointer
// (event id, command id, command name) is stored, never the submitted body.
export function useGuestReceipts(slug: string) {
  const [receipts, setReceipts] = useState<GuestReceiptPointer[]>([]);
  const receiptsRef = useRef<GuestReceiptPointer[]>([]);
  const [storageAvailable, setStorageAvailable] = useState(true);

  useEffect(() => {
    const saved = readGuestReceipts(slug);
    receiptsRef.current = saved.items;
    setReceipts(saved.items);
    setStorageAvailable(saved.available);
  }, [slug]);

  const save = useCallback((items: GuestReceiptPointer[]) => {
    receiptsRef.current = items;
    setReceipts(items);
    if (!writeGuestReceipts(slug, items)) setStorageAvailable(false);
  }, [slug]);

  const rememberReceipt = useCallback((pointer: GuestReceiptPointer) => {
    if (receiptsRef.current.some((item) => item.commandId === pointer.commandId)) return;
    save([...receiptsRef.current, { eventId: pointer.eventId, commandId: pointer.commandId, command: pointer.command }]);
  }, [save]);

  const forgetReceipt = useCallback((commandId: string) => {
    save(receiptsRef.current.filter((item) => item.commandId !== commandId));
  }, [save]);

  return { receipts, receiptsRef, storageAvailable, rememberReceipt, forgetReceipt };
}

// One request id per form key: the same id is replayed on a retry, which is
// what makes the write idempotent. A caller deletes the key once the write is
// settled so the next attempt mints a new id.
export function useCommandIds() {
  const commandIdsRef = useRef<Record<string, string>>({});
  const commandIdFor = useCallback((key: string): string => commandIdForKey(commandIdsRef.current, key), []);
  return { commandIdsRef, commandIdFor };
}
