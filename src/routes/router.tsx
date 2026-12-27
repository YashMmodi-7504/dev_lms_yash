import { createBrowserRouter, Navigate, useParams } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { GuestOnly, RequireAuth, RequirePasswordChanged, RequireRole } from "./guards";
import { lazyPage, suspended } from "@/lib/lazyPage";
import { RouteErrorPage } from "@/pages/RouteErrorPage";
import { LoginPage } from "@/pages/auth/LoginPage";
import { ForcePasswordChangeModal } from "@/pages/auth/ForcePasswordChangeModal";
import { ForgotPasswordPage } from "@/pages/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/auth/ResetPasswordPage";
import { ForbiddenPage } from "@/pages/ForbiddenPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { HomePage } from "@/pages/public/HomePage";
const PublicVerifyPage = lazyPage(() => import("@/pages/public/PublicVerifyPage"), "PublicVerifyPage");
const ProgramsPage = lazyPage(() => import("@/pages/admin/programs/ProgramsPage"), "ProgramsPage");
const InstitutionManager = lazyPage(() => import("@/pages/admin/institutions/InstitutionManager"), "InstitutionManager");
const CourseListPage = lazyPage(() => import("@/pages/admin/courses/CourseListPage"), "CourseListPage");
const CourseBuilderPage = lazyPage(() => import("@/pages/admin/courses/CourseBuilderPage"), "CourseBuilderPage");
const BatchListPage = lazyPage(() => import("@/pages/admin/batches/BatchListPage"), "BatchListPage");
const BatchDetailPage = lazyPage(() => import("@/pages/admin/batches/BatchDetailPage"), "BatchDetailPage");
const UserDirectoryPage = lazyPage(() => import("@/pages/admin/users/UserDirectoryPage"), "UserDirectoryPage");
const AdminDashboardPage = lazyPage(() => import("@/pages/admin/dashboard/AdminDashboardPage"), "AdminDashboardPage");
const AdminReportsPage = lazyPage(() => import("@/pages/admin/reports/AdminReportsPage"), "AdminReportsPage");
const TrainerDashboardPage = lazyPage(() => import("@/pages/trainer/TrainerDashboardPage"), "TrainerDashboardPage");
const AttendancePage = lazyPage(() => import("@/pages/trainer/AttendancePage"), "AttendancePage");
const AttendanceSummaryPage = lazyPage(() => import("@/pages/trainer/AttendanceSummaryPage"), "AttendanceSummaryPage");
const QuestionBankPage = lazyPage(() => import("@/pages/trainer/QuestionBankPage"), "QuestionBankPage");
import { TrainerSectionRedirect } from "@/pages/trainer/TrainerSectionRedirect";
const StudentDashboardPage = lazyPage(() => import("@/pages/student/StudentDashboardPage"), "StudentDashboardPage");
const CourseLearningPage = lazyPage(() => import("@/pages/student/CourseLearningPage"), "CourseLearningPage");
const StudentAttendancePage = lazyPage(() => import("@/pages/student/StudentAttendancePage"), "StudentAttendancePage");
const TestsPage = lazyPage(() => import("@/pages/trainer/TestsPage"), "TestsPage");
const TrainerTestResultsPage = lazyPage(() => import("@/pages/trainer/TrainerTestResultsPage"), "TrainerTestResultsPage");
const StudentTestsPage = lazyPage(() => import("@/pages/student/tests/StudentTestsPage"), "StudentTestsPage");
const TestStartPage = lazyPage(() => import("@/pages/student/tests/TestStartPage"), "TestStartPage");
const TestRunnerPage = lazyPage(() => import("@/pages/student/tests/TestRunnerPage"), "TestRunnerPage");
const StudentTestResultsPage = lazyPage(() => import("@/pages/student/tests/StudentTestResultsPage"), "StudentTestResultsPage");
const ProjectConfigPage = lazyPage(() => import("@/pages/trainer/ProjectConfigPage"), "ProjectConfigPage");
const ProjectReviewPage = lazyPage(() => import("@/pages/trainer/ProjectReviewPage"), "ProjectReviewPage");
const StudentProjectPage = lazyPage(() => import("@/pages/student/StudentProjectPage"), "StudentProjectPage");

/** The blueprint's /student/tests/:id/take now lives at /student/tests/:id (the start page). */
function TakeRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/student/tests/${id}`} replace />;
}

/**
 * Every route from the blueprint (§3). Epic 5 replaced the last PlaceholderPage (the public verify page);
 * PlaceholderPage stays available for future screens.
 * Vercel: every path is served index.html (vercel.json rewrite), so unknown URLs land on the `*` NotFoundPage here.
 * Pages for each role and the public verify page are loaded on demand (lazyPage + Suspense) to keep the first load small;
 * the home, sign-in and error pages stay in the main bundle. A route that throws shows RouteErrorPage.
 */
export const router = createBrowserRouter([{ errorElement: <RouteErrorPage />, children: [
  { path: "/", element: <HomePage /> }, // ELAM-104 — public home page

  // Public, logged-out screens
  {
    element: <AuthLayout />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: "/login", element: <LoginPage /> }, // ELAM-100
          { path: "/forgot-password", element: <ForgotPasswordPage /> }, // ELAM-102
        ],
      },
      { path: "/reset-password", element: <ResetPasswordPage /> }, // ELAM-103
      // ELAM-402 (F21) — public QR verification: no sign-in guard, public API client (no token, no sign-in redirect)
      { path: "/verify/:certificateUid", element: suspended(<PublicVerifyPage />) },
      { path: "/verify", element: suspended(<PublicVerifyPage />) }, // enter an ID by hand
    ],
  },

  // Logged in
  {
    element: <RequireAuth />,
    children: [
      { path: "/change-password", element: <ForcePasswordChangeModal /> }, // ELAM-101
      {
        element: <RequirePasswordChanged />,
        children: [
          {
            element: <AppShell />,
            children: [
              {
                path: "/admin",
                element: <RequireRole roles={["SUPER_ADMIN"]} />,
                children: [
                  { index: true, element: suspended(<AdminDashboardPage />) }, // ELAM-179 — admin dashboard (ELAM-31 / F9)
                  { path: "programs", element: suspended(<ProgramsPage />) }, // ELAM-91 (ELAM-109–112)
                  { path: "institutions", element: suspended(<InstitutionManager />) }, // ELAM-10 (ELAM-41, 42, 116, 117)
                  { path: "courses", element: suspended(<CourseListPage />) }, // ELAM-12 (ELAM-45, 46, 130)
                  { path: "courses/:id", element: suspended(<CourseBuilderPage />) }, // ELAM-12 (ELAM-127–130)
                  { path: "batches", element: suspended(<BatchListPage />) }, // ELAM-14 (ELAM-49, 50, 134, 135)
                  { path: "batches/:id", element: suspended(<BatchDetailPage />) }, // ELAM-14 (ELAM-134, 135) + ELAM-137 CSV import (ELAM-148–154)
                  { path: "users", element: suspended(<UserDirectoryPage />) }, // ELAM-139 (ELAM-164–171, 174)
                  { path: "reports", element: suspended(<AdminReportsPage />) }, // ELAM-179 — reports and CSV export (ELAM-84 / ELAM-85, F22–23)
                ],
              },
              {
                path: "/trainer",
                element: <RequireRole roles={["TRAINER"]} />,
                children: [
                  { index: true, element: suspended(<TrainerDashboardPage />) }, // ELAM-16 (ELAM-53, 54, 201–203)
                  { path: "attendance", element: <TrainerSectionRedirect section="attendance" /> }, // menu entry → first batch
                  { path: "attendance-summary", element: <TrainerSectionRedirect section="attendance-summary" /> },
                  { path: "questions", element: <TrainerSectionRedirect section="questions" /> },
                  { path: "tests", element: <TrainerSectionRedirect section="tests" /> }, // Epic 3 assessments: menu entry → first batch
                  { path: "batches/:id/attendance", element: suspended(<AttendancePage />) }, // ELAM-22 (ELAM-66, 67, 224–227)
                  { path: "batches/:id/attendance-summary", element: suspended(<AttendanceSummaryPage />) }, // ELAM-86 (ELAM-232–236, 238)
                  { path: "batches/:id/questions", element: suspended(<QuestionBankPage />) }, // ELAM-190 (ELAM-247–252)
                  { path: "batches/:id/tests", element: suspended(<TestsPage />) }, // ELAM-192 test creation & scheduling (APIs ELAM-191)
                  { path: "tests/:id/results", element: suspended(<TrainerTestResultsPage />) }, // ELAM-195 trainer results (ELAM-282, 283)
                  { path: "project", element: <TrainerSectionRedirect section="project" /> }, // Epic 4 menu entry → first batch
                  { path: "projects", element: <TrainerSectionRedirect section="projects" /> },
                  { path: "batches/:id/project", element: suspended(<ProjectConfigPage />) }, // ELAM-25 project setup (ELAM-72, 73, 295–298)
                  { path: "batches/:id/projects", element: suspended(<ProjectReviewPage />) }, // ELAM-351 project reviews (ELAM-352–360)
                ],
              },
              {
                path: "/student",
                element: <RequireRole roles={["STUDENT"]} />,
                children: [
                  { index: true, element: suspended(<StudentDashboardPage />) }, // ELAM-18 (ELAM-57–59, 208–211)
                  { path: "batches/:id/learn", element: suspended(<CourseLearningPage />) }, // ELAM-20 (ELAM-62, 63, 215–219)
                  { path: "batches/:id/attendance", element: suspended(<StudentAttendancePage />) }, // ELAM-86 (ELAM-241)
                  { path: "batches/:id/project", element: suspended(<StudentProjectPage />) }, // ELAM-27 participation + ELAM-333 submission
                  { path: "tests", element: suspended(<StudentTestsPage />) }, // ELAM-194 my tests (assumed GET /api/student/tests)
                  { path: "tests/:id", element: suspended(<TestStartPage />) }, // ELAM-194 start page + ELAM-196 retake
                  { path: "tests/:id/attempt/:attemptId", element: suspended(<TestRunnerPage />) }, // ELAM-194 test runner
                  { path: "tests/:id/results", element: suspended(<StudentTestResultsPage />) }, // ELAM-195 student results (ELAM-280, 281)
                  { path: "tests/:id/take", element: <TakeRedirect /> }, // old placeholder path → start page
                ],
              },
            ],
          },
        ],
      },
    ],
  },

  { path: "/403", element: <ForbiddenPage /> },
  { path: "*", element: <NotFoundPage /> },
] }]);
