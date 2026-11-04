import React from 'react';
import { Badge } from './Badge';
import {
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCw,
  BellRing,
  TrendingUp,
  TrendingDown,
  Minus,
  Sparkles,
  Server,
  FileCheck,
  FileX,
} from 'lucide-react';

export type HealthcareStatus =
  // Appointment status
  | 'booked'
  | 'cancelled'
  | 'completed'
  | 'missed'
  // Reminder status
  | 'pending'
  | 'sent'
  | 'acknowledged'
  | 'taken'
  | 'snoozed'
  | 'dismissed'
  // Followup status & trend
  | 'answered'
  | 'expired'
  | 'improving'
  | 'same'
  | 'worsening'
  | 'unknown'
  // Document pipeline status
  | 'uploaded'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'stored'
  | 'failed'
  // Review status
  | 'approved'
  | 'rejected'
  | 'draft'
  // Mode
  | 'mock'
  | 'live';

interface StatusBadgeProps {
  status: HealthcareStatus;
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  label,
  className,
}) => {
  switch (status) {
    case 'booked':
      return (
        <Badge variant="primary" icon={<Clock className="h-3.5 w-3.5" />} className={className}>
          {label || 'Booked'}
        </Badge>
      );
    case 'completed':
    case 'acknowledged':
    case 'taken':
    case 'stored':
    case 'approved':
      return (
        <Badge variant="success" icon={<CheckCircle2 className="h-3.5 w-3.5" />} className={className}>
          {label || (status === 'taken' ? 'Taken' : status === 'stored' ? 'Stored' : status === 'approved' ? 'Approved' : 'Completed')}
        </Badge>
      );
    case 'cancelled':
    case 'dismissed':
    case 'rejected':
    case 'failed':
    case 'missed':
      return (
        <Badge variant="danger" icon={<XCircle className="h-3.5 w-3.5" />} className={className}>
          {label || (status === 'cancelled' ? 'Cancelled' : status === 'failed' ? 'Failed' : status === 'rejected' ? 'Rejected' : 'Dismissed')}
        </Badge>
      );
    case 'pending':
    case 'draft':
      return (
        <Badge variant="warning" icon={<Clock className="h-3.5 w-3.5" />} className={className}>
          {label || (status === 'draft' ? 'AI Draft' : 'Pending')}
        </Badge>
      );
    case 'snoozed':
      return (
        <Badge variant="warning" icon={<BellRing className="h-3.5 w-3.5" />} className={className}>
          {label || 'Snoozed'}
        </Badge>
      );
    case 'sent':
      return (
        <Badge variant="info" icon={<Clock className="h-3.5 w-3.5" />} className={className}>
          {label || 'Sent'}
        </Badge>
      );
    case 'answered':
      return (
        <Badge variant="success" icon={<FileCheck className="h-3.5 w-3.5" />} className={className}>
          {label || 'Answered'}
        </Badge>
      );
    case 'expired':
      return (
        <Badge variant="neutral" icon={<FileX className="h-3.5 w-3.5" />} className={className}>
          {label || 'Expired'}
        </Badge>
      );
    case 'improving':
      return (
        <Badge variant="success" icon={<TrendingUp className="h-3.5 w-3.5" />} className={className}>
          {label || 'Improving'}
        </Badge>
      );
    case 'same':
      return (
        <Badge variant="neutral" icon={<Minus className="h-3.5 w-3.5" />} className={className}>
          {label || 'Same / Stable'}
        </Badge>
      );
    case 'worsening':
      return (
        <Badge variant="danger" icon={<TrendingDown className="h-3.5 w-3.5" />} className={className}>
          {label || 'Worsening'}
        </Badge>
      );
    case 'unknown':
      return (
        <Badge variant="neutral" icon={<Minus className="h-3.5 w-3.5" />} className={className}>
          {label || 'Unknown'}
        </Badge>
      );
    case 'uploaded':
    case 'extracting':
    case 'chunking':
    case 'embedding':
      return (
        <Badge variant="info" icon={<RotateCw className="h-3.5 w-3.5 animate-spin" />} className={className}>
          {label || status.charAt(0).toUpperCase() + status.slice(1)}
        </Badge>
      );
    case 'mock':
      return (
        <Badge variant="warning" icon={<Sparkles className="h-3 w-3" />} className={className} size="sm">
          {label || 'MOCK'}
        </Badge>
      );
    case 'live':
      return (
        <Badge variant="success" icon={<Server className="h-3 w-3" />} className={className} size="sm">
          {label || 'LIVE'}
        </Badge>
      );
    default:
      return (
        <Badge variant="neutral" icon={<AlertTriangle className="h-3.5 w-3.5" />} className={className}>
          {label || status}
        </Badge>
      );
  }
};
