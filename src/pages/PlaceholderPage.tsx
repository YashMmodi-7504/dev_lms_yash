import { useParams } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Stand-in for screens scheduled on later days. Replace one route at a time. */
export function PlaceholderPage({ title, feature, component, day }: { title: string; feature: string; component: string; day: number }) {
  const params = useParams();
  const paramText = Object.entries(params).map(([k, v]) => `${k}=${v}`).join(", ");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Not built yet</CardTitle>
          <CardDescription>
            {feature} · <code className="text-xs">&lt;{component} /&gt;</code> · planned for Day {day}
            {paramText && <> · {paramText}</>}
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          The route, role guard and layout are wired. Build the component and swap it into <code>src/routes/router.tsx</code>.
        </CardContent>
      </Card>
    </div>
  );
}
