import { BudgetSector, CalculatedInsights, Ticket } from '../types';

export function formatLakhs(lakhs: number): string {
  if (lakhs >= 100) {
    const cr = lakhs / 100;
    const formatted = Number.isInteger(cr) ? cr.toFixed(0) : cr.toFixed(2).replace(/0$/, '');
    return `₹${formatted} Cr`;
  }
  const formatted = Number.isInteger(lakhs) ? lakhs.toFixed(0) : lakhs.toFixed(1).replace(/\.0$/, '');
  return `₹${formatted} L`;
}

export function formatDateShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatCategoryLabel(category: string): string {
  return category
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function computeClientInsights(tickets: Ticket[]): CalculatedInsights {
  const totalTickets = tickets.length;
  const resolvedCount = tickets.filter((t) => t.status === 'Resolved').length;
  const unresolved = tickets.filter((t) => t.status !== 'Resolved');
  const unresolvedCount = unresolved.length;
  const criticalUnresolvedCount = unresolved.filter((t) => t.priority === 'Critical').length;
  const highUnresolvedCount = unresolved.filter((t) => t.priority === 'High').length;
  const resolutionRate = totalTickets > 0 ? Math.round((resolvedCount / totalTickets) * 100) : 0;

  const wardCounts = new Map<string, number>();
  const deptCounts = new Map<string, { count: number; unresolved: number }>();
  const catCounts = new Map<string, number>();

  for (const t of tickets) {
    wardCounts.set(t.ward, (wardCounts.get(t.ward) ?? 0) + 1);
    const dept = deptCounts.get(t.department) ?? { count: 0, unresolved: 0 };
    dept.count += 1;
    if (t.status !== 'Resolved') dept.unresolved += 1;
    deptCounts.set(t.department, dept);
    const cat = formatCategoryLabel(t.category);
    catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
  }

  const wardBreakdown = [...wardCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  const departmentBreakdown = [...deptCounts.entries()]
    .map(([name, v]) => ({ name, count: v.count, unresolved: v.unresolved }))
    .sort((a, b) => b.count - a.count);

  const categoryBreakdown = [...catCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return {
    totalTickets,
    unresolvedCount,
    criticalUnresolvedCount,
    highUnresolvedCount,
    resolvedCount,
    resolutionRate,
    topWard: wardBreakdown[0] ?? { name: 'None', count: 0 },
    topDepartment: departmentBreakdown[0] ?? { name: 'None', count: 0 },
    topCategory: categoryBreakdown[0] ?? { name: 'None', count: 0 },
    wardBreakdown,
    departmentBreakdown,
  };
}

export function countSectorComplaints(sector: BudgetSector, tickets: Ticket[]): {
  total: number;
  unresolved: number;
} {
  const matching = tickets.filter((t) => sector.departments.includes(t.department));
  return {
    total: matching.length,
    unresolved: matching.filter((t) => t.status !== 'Resolved').length,
  };
}

export async function compressImageFile(file: File, maxDimension = 1280, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPEG, PNG, or WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Image is larger than 15 MB. Please choose a smaller photo.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('Could not decode the selected image.'));
    element.src = rawDataUrl;
  });

  let { width, height } = img;
  if (width > maxDimension || height > maxDimension) {
    const ratio = Math.min(maxDimension / width, maxDimension / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawDataUrl;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export function priorityTextClass(priority: 'Critical' | 'High' | 'Normal'): string {
  if (priority === 'Critical') return 'text-red-700 font-semibold';
  if (priority === 'High') return 'text-orange-700 font-semibold';
  return 'text-blue-700 font-medium';
}

export function statusTextClass(status: 'Pending' | 'In Progress' | 'Resolved'): string {
  if (status === 'Resolved') return 'text-teal-700 font-medium';
  if (status === 'In Progress') return 'text-amber-700 font-medium';
  return 'text-slate-600 font-medium';
}
