import { createBrowserRouter, Navigate, useParams } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { GuestOnly, RequireAuth, RequirePasswordChanged, RequireRole } from "./guards";
import { LoginPage } from "@/pages/auth/LoginPage";
import { ForcePasswordChangeModal } from "@/pages/auth/ForcePasswordChangeModal";
import { ForgotPasswordPage } from "@/pages/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/auth/ResetPasswordPage";
import { ForbiddenPage } from "@/pages/ForbiddenPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { HomePage } from "@/pages/public/HomePage";
import { PublicVerifyPage } from "@/pages/public/PublicVerifyPage";
import { ProgramsPage } from "@/pages/admin/programs/ProgramsPage";
import { InstitutionManager } from "@/pages/admin/institutions/InstitutionManager";
import { CourseListPage } from "@/pages/admin/courses/CourseListPage";
import { CourseBuilderPage } from "@/pages/admin/courses/CourseBuilderPage";
import { BatchListPage } from "@/pages/admin/batches/BatchListPage";
import { BatchDetailPage } from "@/pages/admin/batches/BatchDetailPage";
import { UserDirectoryPage } from "@/pages/admin/users/UserDirectoryPage";
import { AdminDashboardPage } from "@/pages/admin/dashboard/AdminDashboardPage";
import { AdminReportsPage } from "@/pages/admin/reports/AdminReportsPage";
import { TrainerDashboardPage } from "@/pages/trainer/TrainerDashboardPage";
import { AttendancePage } from "@/pages/trainer/AttendancePage";
import { AttendanceSummaryPage } from "@/pages/trainer/AttendanceSummaryPage";
import { QuestionBankPage } from "@/pages/trainer/QuestionBankPage";
import { TrainerSectionRedirect } from "@/pages/trainer/TrainerSectionRedirect";
import { StudentDashboardPage } from "@/pages/student/StudentDashboardPage";
import { CourseLearningPage } from "@/pages/student/CourseLearningPage";
import { StudentAttendancePage } from "@/pages/student/StudentAttendancePage";
import { TestsPage } from "@/pages/trainer/TestsPage";
import { TrainerTestResultsPage } from "@/pages/trainer/TrainerTestResultsPage";
import { StudentTestsPage } from "@/pages/student/tests/StudentTestsPage";
import { TestStartPage } from "@/pages/student/tests/TestStartPage";
import { TestRunnerPage } from "@/pages/student/tests/TestRunnerPage";
import { StudentTestResultsPage } from "@/pages/student/tests/StudentTestResultsPage";
import { ProjectConfigPage } from "@/pages/trainer/ProjectConfigPage";
import { ProjectReviewPage } from "@/pages/trainer/ProjectReviewPage";
import { StudentProjectPage } from "@/pages/student/StudentProjectPage";

/** The blueprint's /student/tests/:id/take now lives at /student/tests/:id (the start page). */
function TakeRedirect() {
  const { id = "" } = useParams();
  return <Navigate to={`/student/tests/${id}`} replace />;
}

/**
 * Every route from the blueprint (§3). Epic 5 replaced the last PlaceholderPage (the public verify page);
 * PlaceholderPage stays available for future screens.
 */
export const router = createBrowserRouter([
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
      { path: "/verify/:certificateUid", element: <PublicVerifyPage /> },
      { path: "/verify", element: <PublicVerifyPage /> }, // enter an ID by hand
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
                  { index: true, element: <AdminDashboardPage /> }, // ELAM-179 — admin dashboard (ELAM-31 / F9)
                  { path: "programs", element: <ProgramsPage /> }, // ELAM-91 (ELAM-109–112)
                  { path: "institutions", element: <InstitutionManager /> }, // ELAM-10 (ELAM-41, 42, 116, 117)
                  { path: "courses", element: <CourseListPage /> }, // ELAM-12 (ELAM-45, 46, 130)
                  { path: "courses/:id", element: <CourseBuilderPage /> }, // ELAM-12 (ELAM-127–130)
                  { path: "batches", element: <BatchListPage /> }, // ELAM-14 (ELAM-49, 50, 134, 135)
                  { path: "batches/:id", element: <BatchDetailPage /> }, // ELAM-14 (ELAM-134, 135) + ELAM-137 CSV import (ELAM-148–154)
                  { path: "users", element: <UserDirectoryPage /> }, // ELAM-139 (ELAM-164–171, 174)
                  { path: "reports", element: <AdminReportsPage /> }, // ELAM-179 — reports and CSV export (ELAM-84 / ELAM-85, F22–23)
                ],
              },
              {
                path: "/trainer",
                element: <RequireRole roles={["TRAINER"]} />,
                children: [
                  { index: true, element: <TrainerDashboardPage /> }, // ELAM-16 (ELAM-53, 54, 201–203)
                  { path: "attendance", element: <TrainerSectionRedirect section="attendance" /> }, // menu entry → first batch
                  { path: "attendance-summary", element: <TrainerSectionRedirect section="attendance-summary" /> },
                  { path: "questions", element: <TrainerSectionRedirect section="questions" /> },
                  { path: "tests", element: <TrainerSectionRedirect section="tests" /> }, // Epic 3 assessments: menu entry → first batch
                  { path: "batches/:id/attendance", element: <AttendancePage /> }, // ELAM-22 (ELAM-66, 67, 224–227)
                  { path: "batches/:id/attendance-summary", element: <AttendanceSummaryPage /> }, // ELAM-86 (ELAM-232–236, 238)
                  { path: "batches/:id/questions", element: <QuestionBankPage /> }, // ELAM-190 (ELAM-247–252)
                  { path: "batches/:id/tests", element: <TestsPage /> }, // ELAM-192 test creation & scheduling (APIs ELAM-191)
                  { path: "tests/:id/results", element: <TrainerTestResultsPage /> }, // ELAM-195 trainer results (ELAM-282, 283)
                  { path: "project", element: <TrainerSectionRedirect section="project" /> }, // Epic 4 menu entry → first batch
                  { path: "projects", element: <TrainerSectionRedirect section="projects" /> },
                  { path: "batches/:id/project", element: <ProjectConfigPage /> }, // ELAM-25 project setup (ELAM-72, 73, 295–298)
                  { path: "batches/:id/projects", element: <ProjectReviewPage /> }, // ELAM-351 project reviews (ELAM-352–360)
                ],
              },
              {
                path: "/student",
                element: <RequireRole roles={["STUDENT"]} />,
                children: [
                  { index: true, element: <StudentDashboardPage /> }, // ELAM-18 (ELAM-57–59, 208–211)
                  { path: "batches/:id/learn", element: <CourseLearningPage /> }, // ELAM-20 (ELAM-62, 63, 215–219)
                  { path: "batches/:id/attendance", element: <StudentAttendancePage /> }, // ELAM-86 (ELAM-241)
                  { path: "batches/:id/project", element: <StudentProjectPage /> }, // ELAM-27 participation + ELAM-333 submission
                  { path: "tests", element: <StudentTestsPage /> }, // ELAM-194 my tests (assumed GET /api/student/tests)
                  { path: "tests/:id", element: <TestStartPage /> }, // ELAM-194 start page + ELAM-196 retake
                  { path: "tests/:id/attempt/:attemptId", element: <TestRunnerPage /> }, // ELAM-194 test runner
                  { path: "tests/:id/results", element: <StudentTestResultsPage /> }, // ELAM-195 student results (ELAM-280, 281)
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
]);
