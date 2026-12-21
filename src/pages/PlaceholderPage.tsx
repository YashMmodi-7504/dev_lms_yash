import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Stand-in for screens that aren't built yet. Users only see a friendly "coming soon" note;
 * the planning props are kept as data attributes for developers (inspect the element).
 */
export function PlaceholderPage({ title, feature, component, day }: { title: string; feature: string; component: string; day: number }) {
  return (
    <div className="space-y-4" data-feature={feature} data-component={component} data-day={day}>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Coming soon</CardTitle>
          <CardDescription>This part of the LMS is still being built.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Check back later — it will appear here once it's ready.
        </CardContent>
      </Card>
    </div>
  );
}
