/** Texts and locale state shared by the login page and the header account menu. */

export type AuthLocale = "vi" | "en";

export const AUTH_LOCALE_KEY = "xr_auth_locale";
export const AUTH_CALLBACK_KEY = "xr_login_callback";

function readLocal(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function isLocale(value: unknown): value is AuthLocale {
  return value === "vi" || value === "en";
}

function localeFromSettings(): AuthLocale | null {
  const raw = readLocal("xr_settings_v2");
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { locale?: unknown };
    return isLocale(parsed?.locale) ? parsed.locale : null;
  } catch {
    return null;
  }
}

export function readAuthLocale(): AuthLocale {
  const direct = readLocal(AUTH_LOCALE_KEY);
  if (isLocale(direct)) return direct;
  const analytics = readLocal("xr_analytics_locale");
  if (isLocale(analytics)) return analytics;
  const settings = localeFromSettings();
  if (settings) return settings;
  const htmlLang = typeof document !== "undefined" ? document.documentElement.lang : "";
  if (htmlLang.toLowerCase().startsWith("en")) return "en";
  if (htmlLang.toLowerCase().startsWith("vi")) return "vi";
  const nav = typeof navigator !== "undefined" ? navigator.language : "vi";
  return nav.toLowerCase().startsWith("en") ? "en" : "vi";
}

export function saveAuthLocale(locale: AuthLocale): void {
  try {
    window.localStorage.setItem(AUTH_LOCALE_KEY, locale);
  } catch {
    /* storage can be blocked */
  }
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}

const VI = {
  pageTitleLogin: "Đăng nhập · X-Ray Mirror",
  pageTitleCallback: "Đang hoàn tất đăng nhập · X-Ray Mirror",
  loginTitle: "Đăng nhập X-Ray Mirror",
  loginSubtitle: "Đăng nhập bằng tài khoản của bạn để tiếp tục sử dụng X-Ray Mirror.",
  loginWithGoogle: "Đăng nhập với Google",
  googleRedirecting: "Đang chuyển đến Google…",
  loginWithGuest: "Đăng nhập với khách",
  guestPrompt: "Vui lòng",
  registerLink: "đăng ký",
  guestPromptSuffix: "để tạo tài khoản khách mới, hoặc đăng nhập bằng thông tin của bạn.",
  guestEmailLabel: "Email khách / tên đăng nhập",
  guestEmailPlaceholder: "Email khách hoặc tên đăng nhập",
  guestPasswordLabel: "Mật khẩu khách",
  guestPasswordPlaceholder: "Nhập mật khẩu khách",
  forgotPassword: "Quên mật khẩu?",
  loginButton: "Đăng nhập",
  loggingIn: "Đang đăng nhập…",
  forgotPasswordTitle: "Quên mật khẩu",
  forgotPasswordDescription: "Nhập email của bạn để nhận liên kết đặt lại mật khẩu",
  emailLabel: "Email",
  emailPlaceholder: "Nhập email",
  sendResetLinkButton: "Gửi liên kết đặt lại",
  backToLogin: "Quay lại đăng nhập",
  guestRegisterTitle: "Đăng ký tài khoản khách",
  guestRegisterSubtitle: "Đăng ký thông tin tài khoản khách",
  firstName: "Họ",
  lastName: "Tên",
  firstNamePlaceholder: "Nhập họ của bạn",
  lastNamePlaceholder: "Nhập tên của bạn",
  country: "Quốc gia",
  countryPlaceholder: "Chọn quốc gia",
  registerButton: "Đăng ký",
  registering: "Đang đăng ký…",
  turnstileMissing: "Vui lòng hoàn tất xác thực chống bot.",
  turnstileLoading: "Đang tải xác thực chống bot…",
  turnstileUnavailable: "Không tải được xác thực chống bot. Vui lòng tải lại trang.",
  invalidEmail: "Vui lòng nhập email hợp lệ",
  passwordMinLength: "Mật khẩu phải có ít nhất 6 ký tự",
  emailRequired: "Vui lòng nhập email",
  firstNameRequired: "Vui lòng nhập họ",
  lastNameRequired: "Vui lòng nhập tên",
  countryRequired: "Vui lòng chọn quốc gia",
  invalidCredentials: "Email hoặc mật khẩu không đúng",
  loginFailed: "Đăng nhập thất bại. Vui lòng thử lại.",
  registrationFailed: "Đăng ký thất bại. Vui lòng thử lại.",
  forgotPasswordFailed: "Gửi yêu cầu đặt lại mật khẩu thất bại. Vui lòng thử lại.",
  validationFailed: "Dữ liệu không hợp lệ. Vui lòng kiểm tra lại thông tin.",
  registerSuccess: "Đăng ký thành công! Vui lòng kiểm tra email {email} để nhận mật khẩu và kích hoạt tài khoản.",
  forgotPasswordSuccess: "Liên kết đặt lại mật khẩu đã được gửi đến {email}. Vui lòng kiểm tra hộp thư của bạn.",
  loginSuccess: "Đăng nhập thành công!",
  ssoProtectedSession: "Phiên đăng nhập được bảo vệ bởi SSO",
  universityName: "Trường Đại học Nam Cần Thơ",
  privacyPolicy: "Chính sách quyền riêng tư",
  loadingSession: "Đang kiểm tra phiên đăng nhập…",
  callbackTitle: "Đang hoàn tất đăng nhập",
  callbackSubtitle: "Hệ thống đang xác nhận tài khoản và mở trang của bạn.",
  callbackBack: "Quay lại trang đăng nhập",
  goHome: "Về trang chính",
  account: "Tài khoản",
  logout: "Đăng xuất",
  loggingOut: "Đang đăng xuất…",
  roleGuest: "Khách",
  roleAdmin: "Quản trị",
  roleMember: "Thành viên",
  roleSso: "SSO",
  close: "Đóng",
  countries: {
    VN: "Việt Nam", US: "Hoa Kỳ", CN: "Trung Quốc", JP: "Nhật Bản", KR: "Hàn Quốc",
    TH: "Thái Lan", SG: "Singapore", MY: "Malaysia", ID: "Indonesia", PH: "Philippines",
    IN: "Ấn Độ", AU: "Úc", GB: "Vương quốc Anh", FR: "Pháp", DE: "Đức", CA: "Canada",
  },
} as const;

type TextShape = {
  [K in keyof typeof VI]: K extends "countries" ? Record<string, string> : string;
};

const EN: TextShape = {
  pageTitleLogin: "Sign in · X-Ray Mirror",
  pageTitleCallback: "Completing sign-in · X-Ray Mirror",
  loginTitle: "Sign in to X-Ray Mirror",
  loginSubtitle: "Sign in with your account to continue using X-Ray Mirror.",
  loginWithGoogle: "Sign in with Google",
  googleRedirecting: "Redirecting to Google…",
  loginWithGuest: "Sign in as guest",
  guestPrompt: "Please",
  registerLink: "register",
  guestPromptSuffix: "to create a new guest account, or sign in with your details.",
  guestEmailLabel: "Guest email / username",
  guestEmailPlaceholder: "Guest email or username",
  guestPasswordLabel: "Guest password",
  guestPasswordPlaceholder: "Enter guest password",
  forgotPassword: "Forgot password?",
  loginButton: "Sign in",
  loggingIn: "Signing in…",
  forgotPasswordTitle: "Forgot password",
  forgotPasswordDescription: "Enter your email to receive a password reset link",
  emailLabel: "Email",
  emailPlaceholder: "Enter your email",
  sendResetLinkButton: "Send reset link",
  backToLogin: "Back to sign in",
  guestRegisterTitle: "Register a guest account",
  guestRegisterSubtitle: "Register guest account information",
  firstName: "First name",
  lastName: "Last name",
  firstNamePlaceholder: "Enter your first name",
  lastNamePlaceholder: "Enter your last name",
  country: "Country",
  countryPlaceholder: "Select a country",
  registerButton: "Register",
  registering: "Registering…",
  turnstileMissing: "Please complete the anti-bot check.",
  turnstileLoading: "Loading anti-bot check…",
  turnstileUnavailable: "Could not load the anti-bot check. Please reload the page.",
  invalidEmail: "Please enter a valid email",
  passwordMinLength: "Password must be at least 6 characters",
  emailRequired: "Please enter your email",
  firstNameRequired: "First name is required",
  lastNameRequired: "Last name is required",
  countryRequired: "Please select a country",
  invalidCredentials: "Invalid email or password",
  loginFailed: "Sign-in failed. Please try again.",
  registrationFailed: "Registration failed. Please try again.",
  forgotPasswordFailed: "Failed to send the password reset request. Please try again.",
  validationFailed: "Invalid data. Please check your information.",
  registerSuccess: "Registration successful! Check {email} for your password and account activation.",
  forgotPasswordSuccess: "A password reset link has been sent to {email}. Please check your inbox.",
  loginSuccess: "Signed in successfully!",
  ssoProtectedSession: "Sign-in session protected by SSO",
  universityName: "Nam Can Tho University",
  privacyPolicy: "Privacy policy",
  loadingSession: "Checking your session…",
  callbackTitle: "Completing sign-in",
  callbackSubtitle: "Confirming your account and opening your page.",
  callbackBack: "Back to sign in",
  goHome: "Go to the main page",
  account: "Account",
  logout: "Sign out",
  loggingOut: "Signing out…",
  roleGuest: "Guest",
  roleAdmin: "Admin",
  roleMember: "Member",
  roleSso: "SSO",
  close: "Close",
  countries: {
    VN: "Vietnam", US: "United States", CN: "China", JP: "Japan", KR: "South Korea",
    TH: "Thailand", SG: "Singapore", MY: "Malaysia", ID: "Indonesia", PH: "Philippines",
    IN: "India", AU: "Australia", GB: "United Kingdom", FR: "France", DE: "Germany", CA: "Canada",
  },
};

const TEXT: Record<AuthLocale, TextShape> = { vi: VI, en: EN };

export type AuthTextKey = Exclude<keyof TextShape, "countries">;

export function authT(locale: AuthLocale, key: AuthTextKey, vars?: Record<string, string>): string {
  let text = TEXT[locale][key] ?? TEXT.vi[key];
  if (vars) {
    for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, value);
  }
  return text;
}

export function countryName(locale: AuthLocale, code: string): string {
  return TEXT[locale].countries[code] ?? TEXT.vi.countries[code] ?? code;
}
