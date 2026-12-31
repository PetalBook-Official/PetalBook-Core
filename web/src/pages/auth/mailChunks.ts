import { chunk } from '@/lib/chunk'

// The pages of MailPages, each read on its own: the router draws them, and the sign-in page reads ahead those it leads to.
const page = (
  name:
    | 'RegisterPage'
    | 'RegisterConfirmPage'
    | 'RegisterWaitingPage'
    | 'VerifyEmailPage'
    | 'ForgotPage'
    | 'ResetPasswordPage'
    | 'MailStopPage',
) => chunk<object>(() => import('@/pages/auth/MailPages').then((m) => ({ default: m[name] })))

export const RegisterPage = page('RegisterPage')
export const RegisterConfirmPage = page('RegisterConfirmPage')
export const RegisterWaitingPage = page('RegisterWaitingPage')
export const VerifyEmailPage = page('VerifyEmailPage')
export const ForgotPage = page('ForgotPage')
export const ResetPasswordPage = page('ResetPasswordPage')
export const MailStopPage = page('MailStopPage')
