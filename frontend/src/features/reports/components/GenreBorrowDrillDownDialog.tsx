import { Eye } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { UI_STRINGS } from "@/constants/ui-strings";
import type { GenreBorrowDetailsResponse } from "@/features/reports/api/reports-api";
import { formatDateVN, formatIntegerVN } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface GenreBorrowDrillDownDialogProps {
  open: boolean;
  periodLabel: string;
  targetGenreName: string | null;
  data: GenreBorrowDetailsResponse | null;
  isLoading: boolean;
  errorMessage: string | null;
  canInspectCopy: boolean;
  onInspectCopy?: (copyId: number) => void;
  onClose: () => void;
}

/**
 * Interactive drill-down dialog on MH17 (`BM10.1`) showing the exact borrow records
 * underlying a genre's borrow count or the monthly total without leaving the report screen.
 */
export function GenreBorrowDrillDownDialog({
  open,
  periodLabel,
  targetGenreName,
  data,
  isLoading,
  errorMessage,
  canInspectCopy,
  onInspectCopy,
  onClose,
}: GenreBorrowDrillDownDialogProps) {
  const rep = UI_STRINGS.reports;
  const showGenreColumn = targetGenreName === null;
  const title = targetGenreName
    ? rep.drillDownDialogTitleGenre(targetGenreName)
    : rep.drillDownDialogTitleAll;

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => (!nextOpen ? onClose() : undefined)}>
      <DialogContent
        id="dlgChiTietLuotMuonTheLoai"
        data-testid="dlgChiTietLuotMuonTheLoai"
        className="max-w-4xl"
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {periodLabel}
            {data ? ` · ${rep.drillDownSummaryCount(formatIntegerVN(data.total))}` : ""}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            {UI_STRINGS.app.loading}
          </div>
        ) : errorMessage ? (
          <Alert variant="error">{errorMessage}</Alert>
        ) : !data || data.items.length === 0 ? (
          <Alert variant="info">{rep.drillDownEmpty}</Alert>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-slate-200/90">
            <Table id="tblChiTietLuotMuon" data-testid="tblChiTietLuotMuon">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12 text-center">
                    {UI_STRINGS.common.stt}
                  </TableHead>
                  <TableHead className="w-24 text-center">
                    {rep.drillDownColSlipId}
                  </TableHead>
                  <TableHead className="w-24 text-center">{rep.colCopyId}</TableHead>
                  <TableHead>{rep.colBookTitle}</TableHead>
                  {showGenreColumn ? (
                    <TableHead className="w-32">{rep.drillDownColGenre}</TableHead>
                  ) : null}
                  <TableHead className="w-28 text-center">{rep.colBorrowDate}</TableHead>
                  <TableHead className="w-36">{rep.drillDownColReader}</TableHead>
                  <TableHead className="w-32 text-center">
                    {rep.drillDownColStatus}
                  </TableHead>
                  {canInspectCopy ? (
                    <TableHead className="w-24 text-right">
                      {UI_STRINGS.common.actions}
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((item, idx) => {
                  const isReturned = item.return_date !== null;
                  return (
                    <TableRow
                      key={`${item.borrow_slip_id}-${item.copy_id}-${idx}`}
                      className={cn(
                        isReturned && "bg-slate-50/70 opacity-75 hover:opacity-100",
                        !isReturned && item.is_overdue && "bg-red-50/50"
                      )}
                    >
                      <TableCell className="text-center text-xs tabular-nums text-slate-400">
                        {idx + 1}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs tabular-nums text-slate-700">
                        #{item.borrow_slip_id}
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs font-medium tabular-nums text-slate-700">
                        {item.copy_id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900">
                        {item.title}
                      </TableCell>
                      {showGenreColumn ? (
                        <TableCell>
                          <Badge variant="secondary">{item.genre_name}</Badge>
                        </TableCell>
                      ) : null}
                      <TableCell className="text-center text-xs tabular-nums text-slate-700">
                        <div>{formatDateVN(item.borrow_date)}</div>
                        <div className="text-[11px] text-slate-400">
                          {rep.drillDownColDueDate}: {formatDateVN(item.due_date)}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-700">
                        {item.reader_name ? (
                          <div>
                            <div className="font-medium text-slate-900">
                              {item.reader_name}
                            </div>
                            {item.reader_id !== null ? (
                              <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                                #{item.reader_id}
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <span className="italic text-slate-400">
                            {rep.drillDownReaderMasked}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-center">
                        {isReturned ? (
                          <div className="space-y-0.5">
                            <Badge variant="secondary" className="text-[11px]">
                              {item.return_condition &&
                              item.return_condition !== UI_STRINGS.returnCondition.normal
                                ? `${rep.drillDownStatusReturned} (${item.return_condition})`
                                : rep.drillDownStatusReturned}
                            </Badge>
                            <div className="text-[11px] text-slate-400 tabular-nums">
                              {formatDateVN(item.return_date!)}
                            </div>
                          </div>
                        ) : item.is_overdue ? (
                          <Badge variant="danger" className="text-[11px]">
                            {rep.drillDownStatusOverdue}
                          </Badge>
                        ) : (
                          <Badge variant="borrowed" className="text-[11px]">
                            {rep.drillDownStatusBorrowing}
                          </Badge>
                        )}
                      </TableCell>
                      {canInspectCopy ? (
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 px-2 text-[11px]"
                            onClick={() => onInspectCopy?.(item.copy_id)}
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>{rep.overdueViewCopyAction}</span>
                          </Button>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {UI_STRINGS.common.close}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
