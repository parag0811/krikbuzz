import { AuthForm } from "@/components/AuthForm";

export const metadata = {
  title: "Sign in · Krikbuzz Live",
};

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm">
        <AuthForm />
      </div>
    </main>
  );
}
