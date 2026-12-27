'use client';

import React, { useEffect, useRef, useState } from 'react';
import { CircleNotch, SignOut, Warning, WarningCircle, X } from '@phosphor-icons/react';
import { formatSignOutAccountDescription } from '@/lib/utils';

export interface SignOutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  roleLabel?: string;
  userName?: string;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function SignOutModal({
  isOpen,
  onClose,
  onConfirm,
  roleLabel,
  userName,
}: SignOutModalProps): React.ReactElement | null {
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const isSubmittingRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setErrorMessage(null);
    setIsSubmitting(false);
    isSubmittingRef.current = false;

    const focusTimer = setTimeout(() => {
      cancelButtonRef.current?.focus();
    }, 50);

    return (): void => {
      clearTimeout(focusTimer);
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !isSubmitting && !isSubmittingRef.current) {
        onClose();
        return;
      }

      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (e.shiftKey) {
          if (active === first || !dialogRef.current.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last || !dialogRef.current.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return (): void => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const accountDescription = formatSignOutAccountDescription(roleLabel, userName);

  const handleConfirm = async (): Promise<void> => {
    if (isSubmittingRef.current || isSubmitting) return;
    setErrorMessage(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onConfirm();
    } catch (err: unknown) {
      console.warn('[SignOutModal] Sign-out failed:', err);
      setErrorMessage('Unable to sign out right now. Please check your connection and try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="sign-out-modal-title"
      aria-describedby="sign-out-modal-description"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-900/60 p-4 backdrop-blur-xs sm:p-6"
    >
      <div
        className="fixed inset-0 -z-10"
        onClick={() => {
          if (!isSubmitting && !isSubmittingRef.current) {
            onClose();
          }
        }}
        aria-hidden="true"
      />

      <div
        ref={dialogRef}
        className="relative w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-amber-50/60 p-5 dark:border-slate-800 dark:bg-amber-950/20">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/80 dark:text-amber-400">
              <Warning size={22} weight="bold" />
            </div>
            <div>
              <h2
                id="sign-out-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Sign Out Warning
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Please confirm before ending your session.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Close sign out dialog"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X size={18} weight="bold" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-6">
          <p
            id="sign-out-modal-description"
            className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
          >
            You are about to sign out of {accountDescription}. You will need to sign in again to
            access CampusVoice.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <WarningCircle size={16} weight="bold" className="mt-0.5 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              ref={cancelButtonRef}
              type="button"
              disabled={isSubmitting}
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700/60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-red-600 dark:hover:bg-red-500"
            >
              {isSubmitting ? (
                <>
                  <CircleNotch size={14} className="animate-spin" />
                  <span>Signing Out...</span>
                </>
              ) : (
                <>
                  <SignOut size={14} weight="bold" />
                  <span>Yes, Sign Out</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
