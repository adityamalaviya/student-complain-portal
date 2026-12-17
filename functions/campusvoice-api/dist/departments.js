export const PHONE_NUMBER_REGEX = /^[6-9]\d{9}$/;
export const STUDENT_NAME_REGEX = /^[a-zA-Z\s.'-]+$/;
export const INSTITUTIONAL_DEPARTMENTS = [
    { id: 'dept_civil', name: 'Civil', is_academic: true, is_maintenance: true, is_active: true },
    { id: 'dept_comp', name: 'Computer', is_academic: true, is_maintenance: true, is_active: true },
    { id: 'dept_elec', name: 'Electrical', is_academic: true, is_maintenance: true, is_active: true },
    { id: 'dept_mech', name: 'Mechanical', is_academic: true, is_maintenance: true, is_active: true },
    { id: 'dept_water', name: 'Water', is_academic: false, is_maintenance: true, is_active: true },
    { id: 'dept_sanit', name: 'Sanitation', is_academic: false, is_maintenance: true, is_active: true },
];
export const ENROLLMENT_CODE_MAPPINGS = {
    '06': {
        enrollment_code: '06',
        department_id: 'dept_civil',
        confirmed: true,
    },
    '07': {
        enrollment_code: '07',
        department_id: 'dept_comp',
        confirmed: true,
    },
    '09': {
        enrollment_code: '09',
        department_id: 'dept_elec',
        confirmed: true,
    },
    '19': {
        enrollment_code: '19',
        department_id: 'dept_mech',
        confirmed: true,
    },
};
/**
 * Resolves a canonical department descriptor strictly by internal department ID.
 * Never resolves enrollment codes or water/sanitation aliases.
 */
export function resolveDepartment(identifier, registry = INSTITUTIONAL_DEPARTMENTS) {
    if (!identifier) {
        return null;
    }
    const trimmed = identifier.trim();
    if (!trimmed) {
        return null;
    }
    return registry.find((d) => d.id === trimmed) || null;
}
/**
 * Resolves a 2-digit enrollment code to a confirmed, active academic department.
 */
export function resolveEnrollmentCode(code, mappings = ENROLLMENT_CODE_MAPPINGS, registry = INSTITUTIONAL_DEPARTMENTS) {
    const trimmedCode = code.trim();
    if (!/^\d{2}$/.test(trimmedCode)) {
        return null;
    }
    if (!Object.prototype.hasOwnProperty.call(mappings, trimmedCode)) {
        return null;
    }
    const mapping = mappings[trimmedCode];
    if (!mapping || mapping.confirmed !== true || !mapping.department_id) {
        return null;
    }
    const department = registry.find((d) => d.id === mapping.department_id);
    if (!department || !department.is_academic || !department.is_active) {
        return null;
    }
    return { mapping, department };
}
/**
 * Extracts enrollment department code via zero-based slice [7:9] (characters 8-9)
 * and resolves only confirmed active academic mappings. Unmapped or invalid codes are rejected.
 */
export function extractAndMapEnrollment(enrollmentNo, mappings = ENROLLMENT_CODE_MAPPINGS, registry = INSTITUTIONAL_DEPARTMENTS) {
    const trimmed = enrollmentNo ? enrollmentNo.trim() : '';
    if (!/^\d{12}$/.test(trimmed)) {
        return {
            isValid: false,
            code: null,
            departmentId: null,
            departmentName: null,
            mapping: null,
            error: 'Enrollment number must be exactly 12 numeric digits.',
        };
    }
    const code = trimmed.slice(7, 9);
    const resolved = resolveEnrollmentCode(code, mappings, registry);
    if (!resolved) {
        return {
            isValid: false,
            code,
            departmentId: null,
            departmentName: null,
            mapping: null,
            error: `Unmapped, unconfirmed, or inactive enrollment department code '${code}'. Department mappings must never be guessed.`,
        };
    }
    return {
        isValid: true,
        code,
        departmentId: resolved.mapping.department_id,
        departmentName: resolved.department.name,
        mapping: resolved.mapping,
        error: null,
    };
}
/**
 * Checks if a department ID belongs to an active academic department.
 */
export function isAcademicDepartment(identifier, registry = INSTITUTIONAL_DEPARTMENTS) {
    const dept = resolveDepartment(identifier, registry);
    return Boolean(dept && dept.is_academic && dept.is_active);
}
/**
 * Checks if a department ID belongs to an active maintenance department.
 */
export function isMaintenanceDepartment(identifier, registry = INSTITUTIONAL_DEPARTMENTS) {
    const dept = resolveDepartment(identifier, registry);
    return Boolean(dept && dept.is_maintenance && dept.is_active);
}
export function canApprovePhoneChange(departmentId, scope, registry = INSTITUTIONAL_DEPARTMENTS) {
    if (scope !== 'academic') {
        return false;
    }
    return isAcademicDepartment(departmentId, registry);
}
export function getAcademicDepartments(registry = INSTITUTIONAL_DEPARTMENTS) {
    return registry.filter((d) => d.is_academic && d.is_active);
}
export function getMaintenanceDepartments(registry = INSTITUTIONAL_DEPARTMENTS) {
    return registry.filter((d) => d.is_maintenance && d.is_active);
}
/**
 * Translates a confirmed legacy enrollment code ('06', '07', '09', '19') only when
 * reading unmigrated pre-recovery DB documents that lack canonical department IDs.
 */
export function resolveLegacyDepartmentCode(code) {
    if (!code) {
        return null;
    }
    const resolved = resolveEnrollmentCode(code);
    return resolved ? resolved.department : null;
}
/**
 * Returns the canonical enrollment or system code for a canonical department ID.
 */
export function getCanonicalDepartmentCode(departmentId, mappings = ENROLLMENT_CODE_MAPPINGS) {
    if (!departmentId)
        return null;
    const trimmed = departmentId.trim();
    for (const mapping of Object.values(mappings)) {
        if (mapping.department_id === trimmed) {
            return mapping.enrollment_code;
        }
    }
    if (trimmed === 'dept_water')
        return 'WATER';
    if (trimmed === 'dept_sanit')
        return 'SANIT';
    return null;
}
/**
 * Validates department code format based on administrative scopes:
 * - Any department with academic scope (academic only or academic & maintenance)
 *   must use an integer numeric code (2-10 digits, e.g. 06, 07, 09, 19).
 * - Maintenance-only departments must use a non-numeric string code
 *   (2-10 characters containing at least one letter, e.g. WATER, SANIT, HOSTEL).
 */
export function validateDepartmentCodeByScope(rawCode, scopes) {
    const normalizedCode = rawCode.trim().toUpperCase();
    const codeType = scopes.academic ? 'integer' : 'string';
    if (!normalizedCode || normalizedCode.length < 2 || normalizedCode.length > 10) {
        return {
            valid: false,
            normalizedCode,
            codeType,
            error: scopes.academic
                ? 'Academic department code must be a 2-10 digit integer (e.g. 06, 07, 09, 19).'
                : 'Maintenance-only department code must be a 2-10 character text string (e.g. WATER, SANIT).',
        };
    }
    if (scopes.academic) {
        if (!/^\d{2,10}$/.test(normalizedCode)) {
            return {
                valid: false,
                normalizedCode,
                codeType,
                error: 'Departments with Academic scope must store an integer department code (digits only, e.g. 06, 07, 09, 19).',
            };
        }
        return { valid: true, normalizedCode, codeType };
    }
    if (/^\d+$/.test(normalizedCode)) {
        return {
            valid: false,
            normalizedCode,
            codeType,
            error: 'Maintenance-only departments must store a text string department code (e.g. WATER, SANIT), not an integer.',
        };
    }
    if (!/^(?=.*[A-Z])[A-Z0-9_-]{2,10}$/.test(normalizedCode)) {
        return {
            valid: false,
            normalizedCode,
            codeType,
            error: 'Maintenance-only department code must be 2-10 characters (A-Z, 0-9, _, -) and include at least one letter.',
        };
    }
    return { valid: true, normalizedCode, codeType };
}
/**
 * Converts a descriptor to the API Department representation.
 */
export function toDepartmentModel(dept) {
    return {
        $id: dept.id,
        name: dept.name,
        ...(dept.code ? { code: dept.code } : {}),
        is_academic: dept.is_academic,
        is_maintenance: dept.is_maintenance,
        is_active: dept.is_active,
    };
}
const STATUS_MAP = {
    Pending: 'Pending',
    pending: 'Pending',
    open: 'Pending',
    'In Progress': 'In Progress',
    in_progress: 'In Progress',
    Resolved: 'Resolved',
    resolved: 'Resolved',
};
/**
 * Normalizes canonical and legacy complaint status values.
 */
export function normalizeComplaintStatus(status) {
    if (typeof status !== 'string') {
        return null;
    }
    return STATUS_MAP[status.trim()] ?? null;
}
/**
 * Safely reads a string field from an Appwrite document without unsafe casts.
 */
export function readStringField(doc, key) {
    const val = doc[key];
    return typeof val === 'string' ? val : '';
}
/**
 * Safely reads a boolean field from an Appwrite document.
 */
export function readBooleanField(doc, key) {
    const val = doc[key];
    return typeof val === 'boolean' ? val : undefined;
}
/**
 * Safely reads a number field from an Appwrite document.
 */
export function readNumberField(doc, key) {
    const val = doc[key];
    return typeof val === 'number' ? val : undefined;
}
export const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;
/**
 * Calculates five-day complaint delay eligibility according to canonical rules:
 * - Pending complaints become eligible after > 5 days since creation/entering Pending.
 * - In Progress complaints become eligible after > 5 days since last meaningful status change
 *   or substantive progress update (tracked via last_meaningful_update_at).
 * - Resolved complaints are completely excluded.
 */
export function calculateComplaintDelay(complaint, referenceTime = new Date()) {
    const status = normalizeComplaintStatus(complaint.status);
    const refMs = typeof referenceTime === 'number' ? referenceTime : referenceTime.getTime();
    if (!status || status === 'Resolved') {
        return {
            is_delayed: false,
            days_delayed: 0,
            delay_anchor: '',
        };
    }
    let anchorStr = '';
    let reason = '';
    if (status === 'Pending') {
        anchorStr = complaint.created_at || complaint.$createdAt || '';
        reason = 'Complaint pending resolution for more than 5 days without initial response.';
    }
    else if (status === 'In Progress') {
        // In Progress: anchor is last_meaningful_update_at, falling back to created_at
        anchorStr =
            complaint.last_meaningful_update_at ||
                complaint.created_at ||
                complaint.$createdAt ||
                '';
        reason = 'Complaint in progress for more than 5 days without a substantive progress update.';
    }
    if (!anchorStr) {
        return {
            is_delayed: false,
            days_delayed: 0,
            delay_anchor: '',
        };
    }
    const anchorTime = new Date(anchorStr).getTime();
    if (isNaN(anchorTime)) {
        return {
            is_delayed: false,
            days_delayed: 0,
            delay_anchor: anchorStr,
        };
    }
    const elapsedMs = refMs - anchorTime;
    const daysDelayed = Math.max(0, Math.floor(elapsedMs / (24 * 60 * 60 * 1000)));
    const isDelayed = elapsedMs > FIVE_DAYS_MS;
    return {
        is_delayed: isDelayed,
        days_delayed: daysDelayed,
        delay_anchor: anchorStr,
        reason: isDelayed ? reason : undefined,
    };
}
/**
 * Authoritative 5-day delay boolean predicate delegating to calculateComplaintDelay.
 */
export function isComplaintDelayed(complaint, referenceTime = new Date()) {
    return calculateComplaintDelay(complaint, referenceTime).is_delayed;
}
