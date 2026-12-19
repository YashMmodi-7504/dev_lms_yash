import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { AuthLayout } from "@/components/layout/AuthLayout";
import { GuestOnly, HomeRedirect, RequireAuth, RequirePasswordChanged, RequireRole } from "./guards";
import { LoginPage } from "@/pages/auth/LoginPage";
import { ForcePasswordChangeModal } from "@/pages/auth/ForcePasswordChangeModal";
import { ForgotPasswordPage } from "@/pages/auth/ForgotPasswordPage";
import { ResetPasswordPage } from "@/pages/auth/ResetPasswordPage";
import { PlaceholderPage as P } from "@/pages/PlaceholderPage";
import { ForbiddenPage } from "@/pages/ForbiddenPage";
import { NotFoundPage } from "@/pages/NotFoundPage";

/**
 * Every route from the blueprint (§3). Placeholders show which feature,
 * component and day each one belongs to — replace them as you build.
 */
export const router = createBrowserRouter([
  { path: "/", element: <HomeRedirect /> },

  // Public, logged-out screens
  {
    element: <AuthLayout />,
    children: [
      {
        element: <GuestOnly />,
        children: [
          { path: "/login", element: <LoginPage /> }, // ELAM-33
          { path: "/forgot-password", element: <ForgotPasswordPage /> }, // ELAM-38
        ],
      },
      { path: "/reset-password", element: <ResetPasswordPage /> }, // ELAM-38
      // F21 — unauthenticated QR verification
      { path: "/verify/:certificateUid", element: <P title="Verify certificate" feature="F21" component="PublicVerifyPage" day={7} /> },
    ],
  },

  // Logged in
  {
    element: <RequireAuth />,
    children: [
      { path: "/change-password", element: <ForcePasswordChangeModal /> }, // ELAM-36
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
                  { index: true, element: <P title="Admin overview" feature="F9" component="AdminDashboard" day={7} /> },
                  { path: "programs", element: <P title="Programs" feature="F2" component="ProgramFormModal" day={2} /> },
                  { path: "institutions", element: <P title="Institutions" feature="F3" component="InstitutionManager" day={2} /> },
                  { path: "courses", element: <P title="Courses" feature="F4" component="CourseList" day={2} /> },
                  { path: "courses/:id", element: <P title="Course builder" feature="F4" component="CourseBuilder" day={2} /> },
                  { path: "batches", element: <P title="Batches" feature="F5" component="BatchCreatorModal" day={2} /> },
                  { path: "batches/:id", element: <P title="Batch detail" feature="F6 / F18–19" component="StudentCsvUploader + CloseBatchConfirmModal" day={3} /> },
                  { path: "users", element: <P title="Users" feature="F7" component="UserDirectoryTable" day={3} /> },
                  { path: "reports", element: <P title="Reports" feature="F22–23" component="AdminAnalyticsDashboard" day={7} /> },
                ],
              },
              {
                path: "/trainer",
                element: <RequireRole roles={["TRAINER"]} />,
                children: [
                  { index: true, element: <P title="My batches" feature="F9" component="TrainerDashboard" day={4} /> },
                  { path: "batches/:id/attendance", element: <P title="Attendance" feature="F11–12" component="AttendanceSheet" day={4} /> },
                  { path: "batches/:id/questions", element: <P title="Question bank" feature="F13" component="QuestionBankManager" day={5} /> },
                  { path: "batches/:id/tests", element: <P title="Tests" feature="F14" component="TestSchedulerModal" day={5} /> },
                  { path: "tests/:id/results", element: <P title="Test results" feature="F17" component="BatchResultsTable" day={5} /> },
                  { path: "batches/:id/project", element: <P title="Project brief" feature="P1" component="ProjectBriefForm" day={6} /> },
                  { path: "batches/:id/projects", element: <P title="Project review" feature="P5–P7" component="ProjectReviewDrawer" day={6} /> },
                ],
              },
              {
                path: "/student",
                element: <RequireRole roles={["STUDENT"]} />,
                children: [
                  { index: true, element: <P title="My learning" feature="F9 / F20" component="StudentDashboard" day={4} /> },
                  { path: "batches/:id/learn", element: <P title="Course" feature="F10" component="CoursePlayer" day={4} /> },
                  { path: "batches/:id/project", element: <P title="Capstone project" feature="P2–P4" component="TeamBuilderPanel" day={6} /> },
                  { path: "tests/:id/take", element: <P title="Test" feature="F15–16" component="LiveTestRunner" day={5} /> },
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
