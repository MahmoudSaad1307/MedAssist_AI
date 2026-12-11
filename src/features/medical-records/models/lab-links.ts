export type LabPage = 'lab-review' | 'lab-explainer';

interface LabLinkTarget {
  documentId?: string | null;
  /** The patient who owns the document. Carried in the URL so the next page opens on the same patient. */
  patientId?: string | null;
}

/** Builds a link between the lab review and explainer pages. Empty values are left out of the query string. */
export function buildLabPageLink(page: LabPage, { documentId, patientId }: LabLinkTarget): string {
  const params = new URLSearchParams();
  if (documentId) params.set('documentId', documentId);
  if (patientId) params.set('patient', patientId);
  const query = params.toString();
  return `/medical-records/${page}${query ? `?${query}` : ''}`;
}

interface ResolveLabPatientInput {
  /** `patient_id` of the document named in the URL, once it has loaded. */
  documentPatientId: string | null | undefined;
  /** True while the document named in the URL is still loading. */
  resolving: boolean;
  /** `?patient=`, the signed-in patient, or the mock-mode demo patient. */
  activePatientId: string;
}

/**
 * Which patient a lab page works on. The document's own patient wins, so a link that only carries
 * `documentId` still opens the right record. While that document loads the result is empty, so nothing
 * is requested for a patient that might be the wrong one. If the document cannot be loaded, the
 * page falls back to the active patient.
 */
export function resolveLabPatientId({ documentPatientId, resolving, activePatientId }: ResolveLabPatientInput): string {
  if (documentPatientId) return documentPatientId;
  if (resolving) return '';
  return activePatientId;
}
