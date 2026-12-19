import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const allowedEmail = (process.env.ALLOWED_EMAIL || "").trim().toLowerCase();

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.AUTH_GOOGLE_ID || "placeholder",
      clientSecret: process.env.AUTH_GOOGLE_SECRET || "placeholder",
      authorization: {
        params: {
          prompt: "select_account",
        },
      },
    }),
  ],
  pages: {
    signIn: "/login",
    error: "/login",
  },
  callbacks: {
    async signIn({ user }) {
      if (!allowedEmail) return false;
      return (user.email || "").trim().toLowerCase() === allowedEmail;
    },
    async session({ session }) {
      return session;
    },
  },
});

export function isLocalAuthBypassed(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.LOCAL_DEV_BYPASS_AUTH === "true"
  );
}
