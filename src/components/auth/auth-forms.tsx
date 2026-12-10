"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/shared/form-field";
import { requestPasswordReset, signIn, updatePassword, type AuthFormState } from "@/lib/auth/actions";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/paths";

export function AuthCard({ title, description, children }: { title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-navy">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function FormAlert({ tone, children }: { tone: "error" | "success"; children: React.ReactNode }) {
  const Icon = tone === "error" ? AlertCircle : CheckCircle2;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "flex gap-2 rounded-md border border-danger/30 bg-danger/5 p-3 text-sm text-danger"
          : "flex gap-2 rounded-md border border-success/30 bg-success/5 p-3 text-sm text-success"
      }
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}

const initial: AuthFormState = {};

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const [state, action, pending] = useActionState(signIn, initial);
  const { error, fieldErrors } = state;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {notice && !error && <FormAlert tone="error">{notice}</FormAlert>}
      {error && <FormAlert tone="error">{error}</FormAlert>}
      {next && <input type="hidden" name="next" value={next} />}
      <Field label="Email" htmlFor="email" error={fieldErrors?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          autoFocus
          defaultValue={state.email}
          aria-invalid={Boolean(fieldErrors?.email)}
        />
      </Field>
      <Field label="Password" htmlFor="password" error={fieldErrors?.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required aria-invalid={Boolean(fieldErrors?.password)} />
      </Field>
      <SubmitButton pending={pending}>{pending ? "Accesso in corso…" : "Accedi"}</SubmitButton>
      <Link href="/password-dimenticata" className="text-center text-sm text-muted-foreground underline-offset-2 hover:text-navy hover:underline">
        Password dimenticata?
      </Link>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, initial);
  if (state.message) {
    return (
      <div className="flex flex-col gap-4">
        <FormAlert tone="success">{state.message}</FormAlert>
        <Button asChild variant="outline" className="w-full">
          <Link href="/login">Torna all&apos;accesso</Link>
        </Button>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {state.error && <FormAlert tone="error">{state.error}</FormAlert>}
      <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          autoFocus
          defaultValue={state.email}
          aria-invalid={Boolean(state.fieldErrors?.email)}
        />
      </Field>
      <SubmitButton pending={pending}>{pending ? "Invio in corso…" : "Invia il link"}</SubmitButton>
      <Link href="/login" className="text-center text-sm text-muted-foreground underline-offset-2 hover:text-navy hover:underline">
        Torna all&apos;accesso
      </Link>
    </form>
  );
}

export function UpdatePasswordForm() {
  const [state, action, pending] = useActionState(updatePassword, initial);
  const { error, fieldErrors } = state;
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {error && <FormAlert tone="error">{error}</FormAlert>}
      <Field label="Nuova password" htmlFor="password" error={fieldErrors?.password} hint={`Almeno ${PASSWORD_MIN_LENGTH} caratteri.`}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
          autoFocus
          aria-invalid={Boolean(fieldErrors?.password)}
        />
      </Field>
      <Field label="Conferma password" htmlFor="confirm" error={fieldErrors?.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={Boolean(fieldErrors?.confirm)} />
      </Field>
      <SubmitButton pending={pending}>{pending ? "Salvataggio…" : "Salva password"}</SubmitButton>
    </form>
  );
}
