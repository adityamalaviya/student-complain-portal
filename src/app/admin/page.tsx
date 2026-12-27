'use client';

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  SignOut,
  CircleNotch,
  MagnifyingGlass,
  Lock,
  Phone,
  CheckCircle,
  XCircle,
  Clock,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import { useAuth, useAuthGuard } from '@/lib/hooks';
import { resolveDepartment, calculateComplaintDelay } from '@/lib/utils';
import {
  apiGetAdminDashboard,
  apiListAdminComplaints,
  apiUpdateAdminComplaint,
  apiListPhoneChangeRequests,
  apiReviewPhoneChange,
  type ListAdminComplaintsParams,
} from '@/lib/api';
import type { Complaint, ComplaintStatus, AdminMetrics, PhoneChangeRequest } from '@/types';
import {
  ComplaintStatusBadge,
  ComplaintPriorityBadge,
  DepartmentBadge,
  AdminResolutionModal,
  PhoneRejectModal,
  type AdminResolutionSubmitResult,
  LoadingSkeleton,
  EmptyState,
  ErrorState,
  SignOutModal,
} from '@/components';

function formatTimestamp(dateString?: string): string {
  if (!dateString) return 'Recently';
  try {
    const d = new Date(dateString);
    return d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently';
  }
}

export default function AdminDashboardPage(): React.ReactElement {
  const {
    profile,
    loading,
    isAdmin,
    hasMaintenanceScope,
    hasAcademicScope,
    signOutUser,
  } = useAuth();
  useAuthGuard('admin');

  const [activeTab, setActiveTab] = useState<'all' | 'pending' | 'in_progress' | 'resolved'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Selected complaint for resolution modal
  const [selectedComplaint, setSelectedComplaint] = useState<Complaint | null>(null);
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  // Scope-aware Academic & Maintenance Admin section flags
  const isAcademicAdmin = hasAcademicScope;

  const [adminSection, setAdminSection] = useState<'complaints' | 'phone_requests'>('complaints');
  const [phoneRequests, setPhoneRequests] = useState<PhoneChangeRequest[]>([]);
  const [pendingPhoneCount, setPendingPhoneCount] = useState<number>(0);
  const [isPhoneLoading, setIsPhoneLoading] = useState<boolean>(false);
  const [phoneFilter, setPhoneFilter] = useState<
    'pending' | 'approved' | 'rejected' | 'completed' | 'all'
  >('pending');
  const [isReviewSubmitting, setIsReviewSubmitting] = useState<boolean>(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSuccess, setReviewSuccess] = useState<string | null>(null);
  const [rejectModalRequest, setRejectModalRequest] = useState<PhoneChangeRequest | null>(null);
  const [isSignOutModalOpen, setIsSignOutModalOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!isAdmin) return;
    if (hasAcademicScope && !hasMaintenanceScope) {
      setAdminSection('phone_requests');
    } else if (hasMaintenanceScope && !hasAcademicScope) {
      setAdminSection('complaints');
    }
  }, [isAdmin, hasAcademicScope, hasMaintenanceScope]);

  // Fetch admin metrics and complaints queue (maintenance scope only)
  const fetchAdminData = useCallback(async (): Promise<void> => {
    if (!profile || !isAdmin || !hasMaintenanceScope) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setFetchError(null);

    try {
      // Parallel fetch metrics and list
      const params: ListAdminComplaintsParams = { page, limit: 20 };
      if (activeTab === 'pending') {
        params.status = 'Pending';
      } else if (activeTab === 'in_progress') {
        params.status = 'In Progress';
      } else if (activeTab === 'resolved') {
        params.status = 'Resolved';
      }

      const [metricsRes, listRes] = await Promise.all([
        apiGetAdminDashboard(),
        apiListAdminComplaints(params),
      ]);

      if (metricsRes.success && metricsRes.data) {
        setMetrics(metricsRes.data.metrics);
      }

      if (listRes.success && listRes.data) {
        setComplaints(listRes.data.complaints || []);
        setTotalCount(listRes.data.total || 0);
      } else {
        setComplaints([]);
        if (listRes.error && listRes.code !== 'EMPTY_QUEUE') {
          setFetchError(listRes.error);
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error loading admin queue';
      setFetchError(msg);
      setComplaints([]);
    } finally {
      setIsLoading(false);
    }
  }, [profile, isAdmin, hasMaintenanceScope, activeTab, page]);

  useEffect(() => {
    if (isAdmin && hasMaintenanceScope) {
      void fetchAdminData();
    } else if (isAdmin) {
      setIsLoading(false);
    }
  }, [isAdmin, hasMaintenanceScope, fetchAdminData]);

  // Fetch phone change requests for academic admin
  const adminAcademicAssignment = profile?.admin_assignments?.find(
    (a) => a.is_active && a.scope === 'academic'
  );
  const academicDeptIdForAdmin =
    adminAcademicAssignment?.department_id ||
    profile?.department_id ||
    profile?.student_department_id ||
    metrics?.department_id;

  const filterRequestsByDept = useCallback(
    (requests: PhoneChangeRequest[]): PhoneChangeRequest[] => {
      if (!academicDeptIdForAdmin) return requests;
      const targetId = resolveDepartment(academicDeptIdForAdmin)?.id || academicDeptIdForAdmin;
      return requests.filter((r) => {
        const reqDeptId = resolveDepartment(r.academic_department_id)?.id || r.academic_department_id;
        return reqDeptId === targetId;
      });
    },
    [academicDeptIdForAdmin]
  );

  const fetchPhoneRequests = useCallback(async (): Promise<void> => {
    if (!profile || !isAdmin || !hasAcademicScope || !academicDeptIdForAdmin) return;
    setIsPhoneLoading(true);
    try {
      const [filteredRes, pendingRes] = await Promise.all([
        apiListPhoneChangeRequests({
          academic_department_id: academicDeptIdForAdmin,
          status: phoneFilter === 'all' ? undefined : phoneFilter,
        }),
        phoneFilter === 'pending' || phoneFilter === 'all'
          ? Promise.resolve(null)
          : apiListPhoneChangeRequests({
              academic_department_id: academicDeptIdForAdmin,
              status: 'pending',
            }),
      ]);

      if (filteredRes.success && filteredRes.data) {
        const scoped = filterRequestsByDept(filteredRes.data.requests || []);
        setPhoneRequests(scoped);
        if (phoneFilter === 'pending' || phoneFilter === 'all') {
          setPendingPhoneCount(scoped.filter((r) => r.status === 'pending').length);
        }
      }
      if (pendingRes?.success && pendingRes.data) {
        setPendingPhoneCount(filterRequestsByDept(pendingRes.data.requests || []).length);
      }
    } catch {
      // Non-fatal
    } finally {
      setIsPhoneLoading(false);
    }
  }, [profile, isAdmin, hasAcademicScope, academicDeptIdForAdmin, phoneFilter, filterRequestsByDept]);

  const handleQuickApprovePhone = async (requestId: string): Promise<void> => {
    setIsReviewSubmitting(true);
    setReviewError(null);
    setReviewSuccess(null);
    try {
      const res = await apiReviewPhoneChange({
        request_id: requestId,
        decision: 'approved',
      });
      if (res.success) {
        setReviewSuccess('Request successfully marked as approved.');
        await fetchPhoneRequests();
      } else {
        setReviewError(res.error || 'Failed to approve request.');
      }
    } catch {
      setReviewError('Network error while trying to approve request.');
    } finally {
      setIsReviewSubmitting(false);
    }
  };

  const handleConfirmRejectPhone = async (requestId: string, reason: string): Promise<void> => {
    setIsReviewSubmitting(true);
    setReviewError(null);
    setReviewSuccess(null);
    try {
      const res = await apiReviewPhoneChange({
        request_id: requestId,
        decision: 'rejected',
        decision_reason: reason,
      });
      if (res.success) {
        setReviewSuccess('Request successfully marked as rejected.');
        setRejectModalRequest(null);
        await fetchPhoneRequests();
      } else {
        setReviewError(res.error || 'Failed to reject request.');
        throw new Error(res.error || 'Failed to reject request.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error while rejecting request.';
      setReviewError(msg);
      throw err;
    } finally {
      setIsReviewSubmitting(false);
    }
  };

  const displayedPhoneRequests = useMemo(() => {
    return phoneRequests.filter((r) =>
      phoneFilter === 'all' ? true : r.status === phoneFilter
    );
  }, [phoneRequests, phoneFilter]);

  useEffect(() => {
    if (isAdmin && isAcademicAdmin) {
      void fetchPhoneRequests();
    }
  }, [isAdmin, isAcademicAdmin, fetchPhoneRequests]);

  // Handle modal submit
  const handleResolutionSubmit = async (
    complaintId: string,
    newStatus: ComplaintStatus,
    officialResponse: string,
    isSubstantive?: boolean
  ): Promise<AdminResolutionSubmitResult> => {
    try {
      const res = await apiUpdateAdminComplaint(complaintId, {
        status: newStatus,
        official_response: officialResponse,
        ...(typeof isSubstantive === 'boolean' ? { is_substantive: isSubstantive } : {}),
      });

      if (!res.success || !res.data) {
        return {
          success: false,
          error: res.error || 'Failed to persist official department response.',
        };
      }

      // Refetch persisted complaints and metrics from Appwrite rather than relying on transient submission state.
      await fetchAdminData();
      return { success: true };
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unexpected network error while saving update.';
      return {
        success: false,
        error: msg,
      };
    }
  };

  // Filtered complaints by search
  const displayedComplaints = useMemo(() => {
    if (!searchQuery.trim()) return complaints;
    const q = searchQuery.toLowerCase();
    return complaints.filter((c) => {
      const shortId = c.$id.toLowerCase();
      const title = c.title.toLowerCase();
      const student = (c.student_name ?? '').toLowerCase();
      const enrollment = (c.student_enrollment_no ?? '').toLowerCase();
      return (
        shortId.includes(q) ||
        title.includes(q) ||
        student.includes(q) ||
        enrollment.includes(q)
      );
    });
  }, [complaints, searchQuery]);

  if (loading || !profile || !isAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-gray-950">
        <CircleNotch size={32} className="animate-spin text-blue-700 dark:text-blue-400" />
      </div>
    );
  }

  const adminDept = resolveDepartment(metrics?.department_id || profile.department_id);
  const adminDeptName = adminDept?.name || profile.department_name || 'Department';
  const openCount = metrics?.total_open ?? 0;
  const inProgressCount = metrics?.total_in_progress ?? 0;
  const resolvedCount = metrics?.total_resolved ?? 0;
  const allCount = openCount + inProgressCount + resolvedCount;

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 antialiased dark:bg-gray-950 dark:text-slate-100">
      {/* Top App Bar (Screen 6) */}
      <header className="sticky top-0 z-30 w-full border-b border-slate-200 bg-white/95 shadow-xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-12">
          {/* Brand & Department Scope */}
          <div className="flex items-center gap-3 sm:gap-4">
            <Link href="/admin" className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-700 ring-4 ring-blue-100 dark:bg-blue-400 dark:ring-blue-900/30" />
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                CampusVoice
              </span>
            </Link>

            <div className="hidden h-4 w-px bg-slate-200 sm:block dark:bg-slate-800" />

            <div className="hidden sm:inline-flex">
              <DepartmentBadge
                departmentId={adminDept?.id ?? metrics?.department_id ?? profile.department_id}
                name={`${adminDeptName} Admin`}
                size="sm"
              />
            </div>
          </div>

          {/* Right Header Cluster */}
          <div className="flex items-center gap-3 sm:gap-4">
            {/* Quick search input */}
            <div className="relative hidden lg:block">
              <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search records or tickets..."
                className="w-64 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-4 text-xs text-slate-900 transition placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-800/80 dark:text-white dark:focus:border-blue-500"
              />
            </div>

            {/* Admin identity badge */}
            <div className="flex items-center gap-2 border-l border-slate-200 pl-3 sm:pl-4 dark:border-slate-800">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 font-mono text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                ADM
              </div>
              <span className="hidden text-xs font-semibold text-slate-800 xl:inline dark:text-slate-200">
                {profile.name}
              </span>
            </div>

            {/* Sign out */}
            <button
              type="button"
              onClick={() => setIsSignOutModalOpen(true)}
              title="Sign Out"
              aria-label="Sign Out"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-red-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-red-400"
            >
              <SignOut size={15} weight="bold" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Admin Canvas */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 sm:py-10 lg:px-12">
        {/* Scope-Gated Admin Section Switcher */}
        {(hasMaintenanceScope || hasAcademicScope) && (
          <div className="mb-6 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
            {hasMaintenanceScope && (
              <button
                type="button"
                onClick={() => {
                  setAdminSection('complaints');
                  setReviewError(null);
                  setReviewSuccess(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                  adminSection === 'complaints'
                    ? 'bg-blue-700 text-white shadow-xs dark:bg-blue-600'
                    : 'bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <ShieldCheck size={16} weight="bold" />
                <span>Maintenance Queue ({openCount + inProgressCount})</span>
              </button>
            )}
            {hasAcademicScope && (
              <button
                type="button"
                onClick={() => {
                  setAdminSection('phone_requests');
                  setReviewError(null);
                  setReviewSuccess(null);
                }}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
                  adminSection === 'phone_requests'
                    ? 'bg-blue-700 text-white shadow-xs dark:bg-blue-600'
                    : 'bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Phone size={16} weight="bold" />
                <span>Phone Change Requests</span>
                {pendingPhoneCount > 0 && (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    {pendingPhoneCount}
                  </span>
                )}
              </button>
            )}
          </div>
        )}

        {adminSection === 'complaints' && hasMaintenanceScope ? (
          <>
            {/* Sub-Header: Quiet inline metrics & Linear tabs */}
            <div className="mb-8">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                Department Grievances
              </h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
                <span>{openCount} pending review</span>
                <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                <span>{inProgressCount} in progress</span>
                <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                <span>{resolvedCount} resolved this semester</span>
                <span className="h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-700" />
                <span className="text-blue-700 font-medium dark:text-blue-400">SLA standard: 48h</span>
              </p>
            </div>

            {/* Filter Tabs (All Statuses, Pending, In Progress, Resolved) */}
            <div className="flex items-center gap-6 border-b border-slate-200 text-xs font-semibold sm:text-sm dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('all');
                  setPage(1);
                }}
                className={`relative -mb-px pb-2.5 transition ${
                  activeTab === 'all'
                    ? 'border-b-2 border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <span>All Statuses</span>
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {allCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('pending');
                  setPage(1);
                }}
                className={`relative -mb-px pb-2.5 transition ${
                  activeTab === 'pending'
                    ? 'border-b-2 border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <span>Pending</span>
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {openCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('in_progress');
                  setPage(1);
                }}
                className={`relative -mb-px pb-2.5 transition ${
                  activeTab === 'in_progress'
                    ? 'border-b-2 border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <span>In Progress</span>
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {inProgressCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('resolved');
                  setPage(1);
                }}
                className={`relative -mb-px pb-2.5 transition ${
                  activeTab === 'resolved'
                    ? 'border-b-2 border-blue-700 font-bold text-blue-700 dark:border-blue-400 dark:text-blue-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <span>Resolved</span>
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {resolvedCount}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Single Wide Card Container (Screen 6) */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          {/* Context Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-6 py-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} className="text-blue-700 dark:text-blue-400" />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Showing {profile.department_name} assigned complaints
              </span>
            </div>

            <div className="flex items-center gap-4 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Pending Review
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-blue-500" /> In Progress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Resolved
              </span>
            </div>
          </div>

          {/* Spacious Single-Column List */}
          {isLoading ? (
            <div className="p-6">
              <LoadingSkeleton count={3} />
            </div>
          ) : fetchError ? (
            <div className="p-6">
              <ErrorState
                title="Failed to load admin queue"
                message={fetchError}
                onRetry={fetchAdminData}
              />
            </div>
          ) : displayedComplaints.length === 0 ? (
            <div className="p-8">
              <EmptyState
                title="Queue is completely clear"
                description={
                  activeTab === 'all'
                    ? `No grievances currently recorded in ${profile.department_name}.`
                    : activeTab === 'in_progress'
                    ? `No in-progress grievances currently require action in ${profile.department_name}.`
                    : `No ${activeTab} grievances currently require action in ${profile.department_name}.`
                }
              />
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedComplaints.map((complaint) => {
                const shortId = complaint.$id ? complaint.$id.slice(-6).toUpperCase() : '000000';
                const delayInfo = calculateComplaintDelay(complaint);
                return (
                  <li
                    key={complaint.$id}
                    className="flex flex-col justify-between gap-5 px-6 py-7 transition hover:bg-slate-50/60 md:flex-row md:items-center dark:hover:bg-slate-800/30"
                  >
                    <div className="max-w-3xl space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-600 bg-slate-100 px-2 py-0.5 rounded dark:bg-slate-800 dark:text-slate-300">
                          #CV-{shortId}
                        </span>
                        <h2 className="text-sm font-semibold text-slate-900 transition hover:text-blue-700 sm:text-base dark:text-white dark:hover:text-blue-400">
                          <Link href={`/complaints/${complaint.$id}`}>
                            {complaint.title}
                          </Link>
                        </h2>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {complaint.student_name ?? 'Student'}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{complaint.student_enrollment_no ?? '—'}</span>
                        <span>·</span>
                        <span>{formatTimestamp(complaint.$createdAt || complaint.created_at)}</span>
                        <span>·</span>
                        <ComplaintStatusBadge status={complaint.status} size="sm" />
                        {delayInfo.is_delayed && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            <Clock size={12} weight="bold" />
                            <span>Delayed ({delayInfo.days_delayed}d)</span>
                          </span>
                        )}
                        {(complaint.warning_count ?? 0) > 0 && (
                          <Link
                            href={`/complaints/${complaint.$id}`}
                            className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-800 transition hover:bg-red-200 dark:bg-red-950/60 dark:text-red-300"
                          >
                            <WarningCircle size={12} weight="bold" />
                            <span>
                              {complaint.warning_count} Warning
                              {(complaint.warning_count ?? 0) > 1 ? 's' : ''}
                            </span>
                          </Link>
                        )}
                        {complaint.priority === 'high' && (
                          <ComplaintPriorityBadge priority="high" size="sm" />
                        )}
                      </div>

                      {complaint.official_response && (
                        <p className="mt-2 text-xs italic text-slate-600 dark:text-slate-400">
                          Latest Note: &ldquo;{complaint.official_response}&rdquo;
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-3 self-end md:self-center">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedComplaint(complaint);
                          setIsModalOpen(true);
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-blue-700 hover:text-blue-700 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500 dark:hover:text-blue-400"
                      >
                        Resolve / Update
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Card Footer: Quiet Pagination & FERPA Integrity Note */}
          <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-6 py-4 text-xs text-slate-500 sm:flex-row dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
            <div className="flex items-center gap-2">
              <Lock size={14} className="text-blue-700 dark:text-blue-400" />
              <span>Protected by FERPA Cryptographic Audit Trail</span>
            </div>

            <div className="flex items-center gap-4">
              <span>Total records: {totalCount}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page * 20 >= totalCount || isLoading}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        </section>
          </>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                  Student Phone Change Requests
                </h1>
                <p className="mt-1 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
                  Pending requests scoped to {adminDeptName} for identity verification and administrative review.
                </p>
              </div>
            </div>

            {reviewSuccess && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                {reviewSuccess}
              </div>
            )}
            {reviewError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
                {reviewError}
              </div>
            )}

            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-6 py-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <div className="flex items-center gap-2">
                  <Phone size={16} className="text-blue-700 dark:text-blue-400" />
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    Requests ({displayedPhoneRequests.length})
                  </span>
                  <span className="text-slate-400 dark:text-slate-500">•</span>
                  <span>Scope: {adminDeptName}</span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'pending', label: 'Pending' },
                      { key: 'approved', label: 'Approved' },
                      { key: 'rejected', label: 'Rejected' },
                      { key: 'completed', label: 'Completed' },
                      { key: 'all', label: 'All' },
                    ] as const
                  ).map((filterOption) => (
                    <button
                      key={filterOption.key}
                      type="button"
                      onClick={() => setPhoneFilter(filterOption.key)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        phoneFilter === filterOption.key
                          ? 'bg-blue-700 text-white shadow-2xs dark:bg-blue-600'
                          : 'bg-white text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      }`}
                    >
                      {filterOption.label}
                    </button>
                  ))}
                </div>
              </div>

              {isPhoneLoading ? (
                <div className="p-6">
                  <LoadingSkeleton count={3} />
                </div>
              ) : displayedPhoneRequests.length === 0 ? (
                <div className="p-8">
                  <EmptyState
                    title={`No ${phoneFilter === 'all' ? '' : `${phoneFilter} `}requests`}
                    description={`No ${phoneFilter === 'all' ? '' : `${phoneFilter} `}phone change requests found in ${adminDeptName}.`}
                  />
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedPhoneRequests.map((req) => {
                    const reqId = (req as { request_id?: string }).request_id || req.$id;
                    const requestedDate = req.requested_at || req.created_at || req.$createdAt;
                    const statusBadgeClass =
                      req.status === 'pending'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        : req.status === 'approved'
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                        : req.status === 'completed'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300';
                    const statusLabel =
                      req.status.charAt(0).toUpperCase() + req.status.slice(1);
                    return (
                      <li
                        key={reqId}
                        className="flex flex-col justify-between gap-4 px-6 py-5 transition hover:bg-slate-50/60 sm:flex-row sm:items-center dark:hover:bg-slate-800/30"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2.5">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {req.student_name || req.student_user_id || 'Student'}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span>Requested: {formatTimestamp(requestedDate)}</span>
                            {req.old_phone_number && (
                              <>
                                <span>·</span>
                                <span>Current: {req.old_phone_number}</span>
                              </>
                            )}
                            {req.requested_phone_number && (
                              <>
                                <span>·</span>
                                <span>New: {req.requested_phone_number}</span>
                              </>
                            )}
                          </div>
                          {req.reason && (
                            <p className="text-xs italic text-slate-600 dark:text-slate-400">
                              Reason: &ldquo;{req.reason}&rdquo;
                            </p>
                          )}
                          {req.status === 'rejected' && req.decision_reason && (
                            <p className="text-xs font-medium text-red-600 dark:text-red-400">
                              Rejection Reason: {req.decision_reason}
                            </p>
                          )}
                        </div>

                        {req.status === 'pending' && (
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              disabled={isReviewSubmitting}
                              onClick={() => handleQuickApprovePhone(reqId)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50 dark:bg-emerald-500 dark:hover:bg-emerald-600"
                            >
                              <CheckCircle size={14} weight="bold" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={isReviewSubmitting}
                              onClick={() => setRejectModalRequest(req)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 shadow-2xs transition hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:bg-slate-800 dark:text-red-400 dark:hover:bg-red-950/40"
                            >
                              <XCircle size={14} weight="bold" />
                              Reject
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}

        {/* Informational Footnote */}
        <div className="mt-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Institutional Student Affairs &amp; Ombudsman escalation protocols are active. Inquiries over 48 hours without department notes auto-escalate to Dean Council.
        </div>
      </main>

      {/* Centered Resolution Modal (Screen 6) */}
      <AdminResolutionModal
        isOpen={isModalOpen}
        complaint={selectedComplaint}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedComplaint(null);
        }}
        onSubmit={handleResolutionSubmit}
      />

      {/* Centered Phone Change Rejection Modal */}
      <PhoneRejectModal
        isOpen={Boolean(rejectModalRequest)}
        request={rejectModalRequest}
        onClose={() => setRejectModalRequest(null)}
        onSubmit={handleConfirmRejectPhone}
        isSubmitting={isReviewSubmitting}
      />

      {/* Sign Out Warning Modal */}
      <SignOutModal
        isOpen={isSignOutModalOpen}
        onClose={() => setIsSignOutModalOpen(false)}
        onConfirm={signOutUser}
        roleLabel="Department Admin"
        userName={profile.name}
      />

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        CampusVoice Governance Portal • Administrative Jurisdiction: {profile.department_name}
      </footer>
    </div>
  );
}
