import { SignIn } from "@clerk/nextjs";

export const metadata = {
  title: "Sign in · OreCharts",
};

// Clerk renders the unified sign-in / sign-up flow. With magic-link-only
// configured in the Clerk dashboard, new emails create accounts automatically
// so a separate /sign-up route isn't necessary.
export default function SignInPage() {
  return (
    <div className="flex justify-center py-8">
      <SignIn
        signUpUrl="/sign-in"
        forceRedirectUrl="/"
        fallbackRedirectUrl="/"
      />
    </div>
  );
}
