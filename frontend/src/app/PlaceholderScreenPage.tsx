import { useNavigate } from "react-router-dom";
import { ArrowLeft, Construction } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { UI_STRINGS } from "@/constants/ui-strings";

export interface PlaceholderScreenPageProps {
  screenCode: string;
  title: string;
}

/**
 * Route placeholder for Phase 2–6 screens (`MH04`–`MH36`) so all 36 Chapter 5 routes
 * exist and enforce RBAC guards from Phase 1 onward.
 */
export function PlaceholderScreenPage({
  screenCode,
  title,
}: PlaceholderScreenPageProps) {
  const navigate = useNavigate();

  return (
    <div className="mx-auto max-w-2xl py-6">
      <Card>
        <CardHeader className="space-y-3">
          <div className="flex items-center gap-2">
            <Badge variant="default">{screenCode}</Badge>
            <span className="text-xs font-medium text-slate-500">
              {UI_STRINGS.app.underConstructionTitle}
            </span>
          </div>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Construction className="h-5 w-5 text-[#1E3A5F]" aria-hidden="true" />
            <span>{title}</span>
          </CardTitle>
          <CardDescription>{UI_STRINGS.app.underConstructionDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" onClick={() => navigate("/")}>
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{UI_STRINGS.app.backToHome}</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
