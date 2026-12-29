import type { FormFieldDef } from '../src/db/schema.ts';

export const GRIEVANCE_CATEGORIES = [
  'Legal Assistance',
  'Healthcare',
  'Education',
  'Agriculture',
  'Public Infrastructure',
  'Water and Sanitation',
  'Electricity',
  'Government Schemes',
  'Public Safety',
  'Other Public Grievances',
] as const;

export const GRIEVANCE_STATUSES = [
  'Submitted',
  'AI Analysed',
  'Under Review',
  'Assigned to Department',
  'In Progress',
  'Action Taken',
  'Resolved',
  'Additional Information Required',
  'Rejected',
  'Reopened',
] as const;

export function sanitizeGrievanceCategory(raw?: string | null): string {
  if (!raw) return 'Other Public Grievances';
  const match = GRIEVANCE_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  if (match) return match;
  const lower = raw.toLowerCase();
  if (lower.includes('legal') || lower.includes('crime') || lower.includes('police') || lower.includes('landlord')) {
    return 'Legal Assistance';
  }
  if (lower.includes('health') || lower.includes('hospital') || lower.includes('medical')) return 'Healthcare';
  if (lower.includes('school') || lower.includes('college') || lower.includes('scholar') || lower.includes('edu')) {
    return 'Education';
  }
  if (lower.includes('farm') || lower.includes('crop') || lower.includes('agri')) return 'Agriculture';
  if (lower.includes('water') || lower.includes('drain') || lower.includes('sewage') || lower.includes('sanit')) {
    return 'Water and Sanitation';
  }
  if (lower.includes('power') || lower.includes('electr') || lower.includes('transformer') || lower.includes('light')) {
    return 'Electricity';
  }
  if (lower.includes('road') || lower.includes('bridge') || lower.includes('pothole') || lower.includes('infra')) {
    return 'Public Infrastructure';
  }
  if (lower.includes('scheme') || lower.includes('pension') || lower.includes('ration') || lower.includes('welfare')) {
    return 'Government Schemes';
  }
  if (lower.includes('safety') || lower.includes('hazard') || lower.includes('emergency')) return 'Public Safety';
  return 'Other Public Grievances';
}

export const DEFAULT_FORM_TEMPLATES: Array<{
  code: string;
  title: string;
  category: string;
  departmentName: string;
  description: string;
  eligibilityNotes: string;
  requiredDocuments: string[];
  officialPortalUrl: string | null;
  apiConnected: boolean;
  fieldsSchema: FormFieldDef[];
}> = [
  {
    code: 'AP-WELFARE-SCHEME-2026',
    title: 'Government Welfare Scheme Assistance Application',
    category: 'Government Schemes',
    departmentName: 'Social Welfare & Government Schemes',
    description:
      'Guided application draft for Andhra Pradesh household welfare, pension, or financial assistance schemes.',
    eligibilityNotes:
      'Eligibility varies by specific scheme (typically residency in Andhra Pradesh, household income ceiling, and category criteria). Confirm final criteria on the official scheme portal before filing.',
    requiredDocuments: [
      'Identity Proof (Aadhaar / Voter ID)',
      'Address Proof / Ration Card',
      'Income Certificate',
      'Bank Passbook Copy (if benefit transfer applies)',
    ],
    officialPortalUrl: 'https://gramawardsachivalayam.ap.gov.in/',
    apiConnected: false,
    fieldsSchema: [
      { key: 'applicantName', label: 'Applicant Full Name', type: 'text', required: true, placeholder: 'Enter full legal name' },
      { key: 'schemeName', label: 'Scheme / Assistance Requested', type: 'text', required: true, placeholder: 'e.g., Old Age Pension, Housing, Ration Card' },
      { key: 'phone', label: 'Mobile Number', type: 'text', required: true, placeholder: '10-digit mobile number' },
      { key: 'district', label: 'District', type: 'text', required: true, placeholder: 'e.g., Guntur, Krishna, Nellore' },
      { key: 'constituencyOrMandal', label: 'Constituency / Mandal / Ward', type: 'text', required: true, placeholder: 'Ward or Mandal name' },
      { key: 'householdIncome', label: 'Approx. Annual Household Income (INR)', type: 'number', required: true, placeholder: 'e.g., 120000' },
      { key: 'familyMembers', label: 'Number of Family Members', type: 'number', required: false, placeholder: 'e.g., 4' },
      { key: 'reasonForAssistance', label: 'Summary of Request / Need', type: 'textarea', required: true, placeholder: 'Describe your household situation and support requested' },
    ],
  },
  {
    code: 'AP-PUBLIC-GRIEVANCE-2026',
    title: 'Official Public Grievance Representation',
    category: 'Public Infrastructure',
    departmentName: 'Municipal Administration & Urban Development',
    description:
      'Formal citizen representation for road, drainage, water, electricity, or civic service complaints. Can be filed directly into the connected PrajaSetu Government Portal.',
    eligibilityNotes: 'Open to all Andhra Pradesh residents reporting public service disruptions or infrastructure defects.',
    requiredDocuments: ['Photograph of the issue (recommended)', 'Location details / Landmark'],
    officialPortalUrl: 'https://meekosam.ap.gov.in/',
    apiConnected: true,
    fieldsSchema: [
      { key: 'citizenName', label: 'Citizen Full Name', type: 'text', required: true },
      { key: 'category', label: 'Grievance Category', type: 'select', required: true, options: [...GRIEVANCE_CATEGORIES] },
      { key: 'issueTitle', label: 'Brief Issue Title', type: 'text', required: true },
      { key: 'district', label: 'District', type: 'text', required: true },
      { key: 'wardOrLocality', label: 'Ward / Locality / Landmark', type: 'text', required: true },
      { key: 'durationOfIssue', label: 'Since When Is This Happening?', type: 'text', required: false, placeholder: 'e.g., Past 10 days' },
      { key: 'detailedDescription', label: 'Detailed Problem Description', type: 'textarea', required: true },
    ],
  },
  {
    code: 'AP-WATER-SANITATION-2026',
    title: 'Water Supply & Drainage Service Request',
    category: 'Water and Sanitation',
    departmentName: 'Water Resources & Sanitation',
    description:
      'Targeted service request for pipeline leaks, contaminated drinking water, overflowing drains, or missed sanitation pickup.',
    eligibilityNotes: 'Open to affected residents, RWAs, and ward citizens.',
    requiredDocuments: ['Photo of leak/drainage issue', 'Exact street/landmark reference'],
    officialPortalUrl: 'https://meekosam.ap.gov.in/',
    apiConnected: true,
    fieldsSchema: [
      { key: 'citizenName', label: 'Citizen Full Name', type: 'text', required: true },
      {
        key: 'issueType',
        label: 'Issue Type',
        type: 'select',
        required: true,
        options: ['No Water Supply', 'Contaminated Water', 'Pipeline Leakage', 'Drainage Overflow', 'Garbage / Sanitation Delay'],
      },
      { key: 'district', label: 'District', type: 'text', required: true },
      { key: 'wardOrLocality', label: 'Ward / Street / Landmark', type: 'text', required: true },
      { key: 'affectedHouseholds', label: 'Estimated Affected Households', type: 'number', required: false },
      { key: 'detailedDescription', label: 'Problem Details & Health Risk', type: 'textarea', required: true },
    ],
  },
  {
    code: 'AP-LEGAL-AID-DRAFT-2026',
    title: 'Free Legal Aid Request & Notice Draft',
    category: 'Legal Assistance',
    departmentName: 'Legal Aid & Civil Services',
    description:
      'Prepares a structured legal aid request package for District Legal Services Authority (DLSA) or a civil notice draft. External legal filing requires professional review.',
    eligibilityNotes:
      'AI guidance is informational only and not a substitute for an advocate. Free legal aid eligibility is verified by DLSA / APSLSA under Legal Services Authorities Act.',
    requiredDocuments: ['Identity Proof', 'Agreement / Receipts / Evidence Copy', 'Income Proof (if claiming income-based legal aid)'],
    officialPortalUrl: 'https://nalsa.gov.in/',
    apiConnected: false,
    fieldsSchema: [
      { key: 'applicantName', label: 'Applicant Name', type: 'text', required: true },
      { key: 'disputeType', label: 'Type of Dispute / Legal Matter', type: 'text', required: true, placeholder: 'e.g., Security deposit refusal, consumer defect' },
      { key: 'opposingParty', label: 'Opposing Party Name (if known)', type: 'text', required: false },
      { key: 'incidentDate', label: 'Key Incident / Agreement Date', type: 'date', required: false },
      { key: 'amountInvolved', label: 'Amount Involved (INR, if applicable)', type: 'number', required: false },
      { key: 'summaryOfFacts', label: 'Chronological Summary of Facts', type: 'textarea', required: true },
    ],
  },
  {
    code: 'AP-EDUCATION-SCHOLARSHIP-2026',
    title: 'Education Scholarship / Fee Assistance Inquiry',
    category: 'Education',
    departmentName: 'School & Higher Education',
    description:
      'Prepares a structured inquiry or grievance draft for delayed scholarship disbursements, fee reimbursement, or school facility concerns.',
    eligibilityNotes: 'Official disbursement timelines and eligibility require verification on the state education portal.',
    requiredDocuments: ['Student ID / Bonafide Certificate', 'Income Certificate', 'Fee Receipt or Application ID'],
    officialPortalUrl: 'https://jnanabhumi.ap.gov.in/',
    apiConnected: false,
    fieldsSchema: [
      { key: 'studentOrParentName', label: 'Student / Parent Name', type: 'text', required: true },
      { key: 'institutionName', label: 'School / College Name', type: 'text', required: true },
      { key: 'courseOrClass', label: 'Class / Course / Year', type: 'text', required: true },
      { key: 'district', label: 'District', type: 'text', required: true },
      { key: 'applicationRef', label: 'Existing Application Ref (if any)', type: 'text', required: false },
      { key: 'issueSummary', label: 'Details of Concern', type: 'textarea', required: true },
    ],
  },
];

const ALLOWED_UPLOAD_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export function parseValidatedUpload(dataUrl: string): { mimeType: string; buffer: Buffer } {
  const match = /^data:([a-zA-Z0-9/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Invalid file encoding. Please upload a JPEG, PNG, WebP image or PDF document.');
  }
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_UPLOAD_MIMES.has(mimeType)) {
    throw new Error('Unsupported file type. Allowed types: JPEG, PNG, WebP, and PDF.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
    throw new Error('File must be smaller than 6 MB.');
  }
  if (mimeType === 'application/pdf' && buffer.subarray(0, 4).toString('ascii') !== '%PDF') {
    throw new Error('Uploaded file does not appear to be a valid PDF document.');
  }
  if (
    mimeType === 'image/png' &&
    !(buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47)
  ) {
    throw new Error('Uploaded file does not appear to be a valid PNG image.');
  }
  if (mimeType === 'image/jpeg' && !(buffer[0] === 0xff && buffer[1] === 0xd8)) {
    throw new Error('Uploaded file does not appear to be a valid JPEG image.');
  }
  if (
    mimeType === 'image/webp' &&
    !(
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    )
  ) {
    throw new Error('Uploaded file does not appear to be a valid WebP image.');
  }
  return { mimeType, buffer };
}

export const AP_DISTRICT_COORDS: Record<string, { lat: number; lng: number }> = {
  Srikakulam: { lat: 18.2949, lng: 83.8938 },
  Vizianagaram: { lat: 18.1067, lng: 83.3956 },
  Parvathipuram: { lat: 18.7803, lng: 83.4267 },
  'Alluri Sitharama Raju': { lat: 18.0833, lng: 82.6667 },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185 },
  Anakapalli: { lat: 17.6913, lng: 83.0039 },
  Kakinada: { lat: 16.9891, lng: 82.2475 },
  'East Godavari': { lat: 17.0005, lng: 81.804 },
  Konaseema: { lat: 16.5787, lng: 82.0061 },
  Eluru: { lat: 16.7107, lng: 81.0952 },
  'West Godavari': { lat: 16.5449, lng: 81.5212 },
  NTR: { lat: 16.5062, lng: 80.648 },
  Krishna: { lat: 16.1875, lng: 81.1389 },
  Palnadu: { lat: 16.2356, lng: 80.0499 },
  Guntur: { lat: 16.3067, lng: 80.4365 },
  Bapatla: { lat: 15.9044, lng: 80.4675 },
  Prakasam: { lat: 15.5057, lng: 80.0499 },
  Nellore: { lat: 14.4426, lng: 79.9865 },
  Tirupati: { lat: 13.6288, lng: 79.4192 },
  Chittoor: { lat: 13.2172, lng: 79.1003 },
  Annamayya: { lat: 14.0596, lng: 78.7518 },
  Kadapa: { lat: 14.4673, lng: 78.8242 },
  Nandyal: { lat: 15.4777, lng: 78.4836 },
  Kurnool: { lat: 15.8281, lng: 78.0373 },
  Anantapur: { lat: 14.6819, lng: 77.6006 },
  'Sri Sathya Sai': { lat: 14.1652, lng: 77.8091 },
};

export function lookupDistrictCoords(district?: string | null): { lat: number; lng: number } | null {
  if (!district) return null;
  const trimmed = district.trim().toLowerCase();
  for (const [key, coords] of Object.entries(AP_DISTRICT_COORDS)) {
    if (trimmed === key.toLowerCase() || trimmed.includes(key.toLowerCase())) {
      return coords;
    }
  }
  return null;
}
