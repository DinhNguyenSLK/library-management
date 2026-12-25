import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { RenewalSlipResponse } from "@/features/readers/api/readers-api";
import { formatDateVN } from "@/lib/formatters";

interface RenewalSlipDetailDialogProps {
  slip: RenewalSlipResponse | null;
  onClose: () => void;
  onReprint: () => void;
}

/**
 * Detail viewer & BM2 reprint dialog for historical card renewals on MH08.
 */
export function RenewalSlipDetailDialog({
  slip,
  onClose,
  onReprint,
}: RenewalSlipDetailDialogProps) {
  const r = UI_STRINGS.readers;

  return (
    <Dialog
      open={slip !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent
        id="dlgChiTietPhieuGiaHan"
        data-testid="dlgChiTietPhieuGiaHan"
        className="max-w-lg print:hidden"
      >
        <DialogHeader>
          <DialogTitle>
            {slip ? r.renewalDetailModalTitle(slip.id) : ""}
          </DialogTitle>
          <DialogDescription>{r.renewalDetailModalDescription}</DialogDescription>
        </DialogHeader>

        {slip ? (
          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200/85 bg-slate-50/80 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.bm2SlipIdLabel}
              </dt>
              <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                #{slip.id}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.readerIdLabel}
              </dt>
              <dd className="mt-1 font-mono font-semibold text-slate-900 tabular-nums">
                #{slip.reader_id}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.readerFullNameLabel}
              </dt>
              <dd className="mt-1 font-semibold text-slate-900">{slip.full_name}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.renewalDateLabel}
              </dt>
              <dd className="mt-1 font-medium text-slate-900 tabular-nums">
                {formatDateVN(slip.renewal_date)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.oldExpiryLabel}
              </dt>
              <dd className="mt-1 font-medium text-slate-700 tabular-nums">
                {formatDateVN(slip.old_expiry_date)}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {r.newExpiryLabel}
              </dt>
              <dd className="mt-1 font-semibold text-[#2D7A62] tabular-nums">
                {formatDateVN(slip.new_expiry_date)}
              </dd>
            </div>
          </dl>
        ) : null}

        <DialogFooter>
          <Button
            id="butDongChiTietPhieuGiaHan"
            data-testid="butDongChiTietPhieuGiaHan"
            type="button"
            variant="outline"
            onClick={onClose}
          >
            {UI_STRINGS.common.close}
          </Button>
          <Button
            id="butInLaiBM2"
            data-testid="butInLaiBM2"
            type="button"
            disabled={!slip}
            onClick={onReprint}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            <span>{r.reprintRenewalButton}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
