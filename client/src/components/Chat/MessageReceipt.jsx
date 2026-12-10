import { AlertCircle, Check, CheckCheck, Clock } from 'lucide-react';

const RECEIPTS = {
  sending: { Icon: Clock, label: 'Sending' },
  failed: { Icon: AlertCircle, label: 'Not sent' },
  sent: { Icon: Check, label: 'Sent' },
  delivered: { Icon: CheckCheck, label: 'Delivered' },
  read: { Icon: CheckCheck, label: 'Read' },
};

export function MessageReceipt({ status }) {
  const receipt = RECEIPTS[status];
  if (!receipt) return null;
  const { Icon, label } = receipt;

  return (
    <span className='inline-flex shrink-0 items-center' title={label}>
      <Icon
        aria-hidden='true'
        size={status === 'sending' ? 12 : 15}
        strokeWidth={status === 'read' ? 2.4 : 2}
        className={status === 'read' ? 'text-receipt' : 'text-muted-foreground'}
      />
      <span className='sr-only'>{label}</span>
    </span>
  );
}
