//! Public errors contain a stable category, never provider payloads, prompts or raw stderr.
use super::*;
pub const UNKNOWN: &str = "توقّف المزوّد دون تحديد السبب. جرّب هذا المشارك وحده.";
pub const EMPTY: &str = "انتهى الطلب بلا نص. لم يُبلّغ المزوّد عن نفاد الحصة.";
pub const INSTALL: &str = "غير مثبّتة على هذا الكمبيوتر.";
pub const START: &str = "تعذّر بدء جلسة المشارك. تحقق من تشغيل أداة المزوّد.";
pub const TIME: &str = "انتهت مهلة الاتصال بالمزوّد. أعد المحاولة عند استقرار الاتصال.";
pub const TOOL: &str = "لم تكتمل خطوة الأداة. أعد المحاولة بطلب محدّد.";
pub const ACCESS: &str = "تعذّر تأكيد صلاحية أداة المتصفح لهذه الجلسة.";
pub const LIMIT: &str = "وصلت هذه المداخلة إلى 12 خطوة على المشروع. حدّد ملفًا أو جزءًا أصغر.";
pub const MALFORMED: &str = "لم يصل طلب المشروع بصيغة واضحة. لم تُنفّذ الخطوة الملتبسة.";
const ERRORS: &[(&str, &str, &[&str])] = &[
    (
        "context",
        "تجاوزت الرسالة سعة السياق. اختصر المراجع أو ابدأ اجتماعًا جديدًا.",
        &[
            "context_length",
            "contextwindow",
            "context window",
            "prompt is too long",
            "input too long",
            "maximum context",
        ],
    ),
    (
        "truncated",
        "توقف الرد بسبب طوله. اطلب جزءًا أصغر.",
        &[
            "max_tokens",
            "max_output_tokens",
            "max_output_chars",
            "output limit",
            "max_turn_requests",
            "max_turns",
        ],
    ),
    (
        "quota",
        "أبلغ المزوّد بوصول الحساب لحد الاستخدام. راجع الحصة أو اختر مشاركًا آخر.",
        &[
            "usage_limit",
            "usagelimit",
            "usage limit",
            "hit your limit",
            "exceeded your current quota",
            "insufficient_quota",
            "quota exceeded",
            "quota exhausted",
            "exhausted your quota",
            "quota has been exhausted",
            "quota is exhausted",
            "quota has been exceeded",
            "usage cap reached",
            "exhausted_quota",
            "quota limit",
            "out of credits",
            "credit balance",
            "billing hard limit",
            "hit your weekly",
            "hit your session",
            "hit your org",
            "reached your usage limit",
            "reached your monthly limit",
            "reached your weekly limit",
            "reached your session limit",
            "reached your quota",
            "usage cap",
            "quota_exceeded",
            "quotaexceeded",
            "credit limit",
            "insufficient credits",
            "billing_limit",
            "usage-limited",
        ],
    ),
    (
        "rate",
        "المزوّد يقيّد عدد الطلبات مؤقتًا. انتظر قليلًا قبل إعادة المحاولة.",
        &[
            "429",
            "rate_limit",
            "ratelimit",
            "rate limit",
            "too many requests",
            "rate-limited",
            "resource_exhausted",
        ],
    ),
    (
        "auth",
        "تعذّر التحقق من تسجيل الدخول. سجّل الدخول لأداة المزوّد ثم حدّث القائمة.",
        &[
            "unauthorized",
            "unauthenticated",
            "not logged in",
            "not authenticated",
            "login required",
            "please log in",
            "please run /login",
            "authentication failed",
            "authentication required",
            "authentication_error",
            "authenticationerror",
            "invalid_api_key",
            "401",
            "auth_required",
            "token expired",
            "invalid_grant",
        ],
    ),
    (
        "effort",
        "مستوى التفكير غير مدعوم لهذا النموذج. غيّره من بطاقة المشارك.",
        &[
            "unsupported effort",
            "reasoning.effort",
            "reasoning_effort",
            "effort level",
            "effort is not supported",
        ],
    ),
    (
        "model",
        "هذا النموذج غير متاح للحساب. حدّث القائمة أو اختر نموذجًا آخر.",
        &[
            "model_not_found",
            "modelnotfound",
            "unknown model",
            "unsupported model",
            "model is not available",
            "model is not supported",
            "model not supported",
            "model not found",
            "model not available",
            "model unavailable",
            "invalid model",
            "unsupported_model",
        ],
    ),
    (
        "refused",
        "لم يسمح المزوّد بهذا الطلب. راجع الصلاحيات أو صياغة السؤال.",
        &[
            "refusal",
            "permission_denied",
            "access_denied",
            "request_disallowed",
            "permission denied",
            "forbidden",
            "403",
            "rejected",
            "access denied",
            "safety_filter",
        ],
    ),
    (
        "cancelled",
        "أُلغي طلب المشارك.",
        &["cancelled", "canceled", "interrupted", "aborted"],
    ),
    (
        "busy",
        "خدمة المزوّد مشغولة مؤقتًا. جرّب لاحقًا.",
        &[
            "overloaded",
            "capacity",
            "unavailable",
            "503",
            "502",
            "504",
            "internal_server_error",
            "internal server error",
        ],
    ),
    (
        "timeout",
        TIME,
        &[
            "timeout",
            "timed out",
            "deadline exceeded",
            "deadline_exceeded",
        ],
    ),
    (
        "network",
        "تعذّر الاتصال بخدمة المزوّد. تحقق من الشبكة.",
        &[
            "connection refused",
            "connection failed",
            "connection error",
            "connection lost",
            "connection reset",
            "connection interrupted",
            "connect failed",
            "failed to connect",
            "network error",
            "network is unreachable",
            "network request failed",
            "network_error",
            "socket error",
            "socket hang up",
            "dns error",
            "tls error",
            "econn",
            "os error 100",
            "stream disconnected",
            "transport error",
            "error sending request",
        ],
    ),
];
pub fn unstarted(e: &std::io::Error) -> &'static str {
    if e.kind() == std::io::ErrorKind::NotFound {
        INSTALL
    } else {
        START
    }
}
pub fn classify(text: &str) -> Option<&'static str> {
    let lower = text.to_lowercase();
    ERRORS
        .iter()
        .find(|(_, _, keys)| {
            keys.iter().any(|k| {
                if k.bytes().all(|b| b.is_ascii_digit()) {
                    return lower
                        .split(|c: char| !c.is_ascii_alphanumeric())
                        .any(|part| part == *k);
                }
                lower.contains(k)
            })
        })
        .map(|e| e.1)
}
pub fn event(v: &V) -> String {
    // Only inspect fields of an error. Usage metrics, inferred limits and agent text are not errors.
    let mut reason = String::new();
    for key in [
        "message",
        "error",
        "code",
        "type",
        "subtype",
        "stopReason",
        "status",
        "details",
        "codexErrorInfo",
        "error_type",
        "errorMessage",
    ] {
        if let Some(value) = v.get(key) {
            reason.push(' ');
            reason.push_str(&value.to_string())
        }
    }
    if let Some(s) = v.as_str() {
        reason.push_str(s)
    }
    if v["is_error"] == true {
        reason.push_str(v["result"].as_str().unwrap_or(""));
    } else if v["status"] == "ERROR" || v["status"] == "FAILED" {
        reason.push_str(v["response"].as_str().unwrap_or(""));
    }
    classify(&reason).unwrap_or(UNKNOWN).into()
}
pub fn code(s: &str) -> &'static str {
    if let Some(e) = ERRORS.iter().find(|e| e.1 == s) {
        return e.0;
    }
    match s {
        EMPTY => "empty",
        INSTALL => "install",
        live::muse::SUBSCRIPTION => "auth",
        live::muse::UPDATE => "start",
        live::muse::NO_BROWSER => "browser",
        remote::COMPUTER_ONLY => "computer",
        _ if s.contains("مهلة تحميل") => "browser_timeout",
        _ if s.contains("مهلة") => "timeout",
        _ if s.contains("المزوّد. تحقق من التثبيت") => "start",
        _ if s.contains("بيانات جلسة المتصفح") => "browser_session",
        _ if s.contains("Chrome أو Edge") => "browser_install",
        _ if s.contains("نموذج غير معروف") => "model",
        START => "start",
        TOOL => "tool",
        ACCESS => "browser_permission",
        LIMIT => "project_steps",
        MALFORMED => "project_format",
        _ if s.contains("نافذة اختيار المجلد") => "picker_open",
        _ if s.contains("مستكشف ويندوز") || s.contains("منتقي المجلدات") => {
            "picker"
        }
        _ if s.contains("مسارًا محليًا") || s.contains("مجلد مشروع") => {
            "project_path"
        }
        _ if s.contains("الملف أو المجلد") => "project_missing",
        _ if s.contains("المسار خارج النطاق") => "project_denied",
        _ if s.contains("مفتاح المزوّد") => "key",
        _ if s.contains("نماذج صالحة") => "catalog",
        _ if s.contains("المتصفح") => "browser",
        _ if s.contains("نافذة ثانية") => "conflict",
        _ if s.contains("الجهد") || s.contains("جهد غير") => "effort",
        _ if s.contains("النموذج") || s.contains("النماذج") => "model",
        _ if s.contains("توقفت أداة") => "exit",
        _ if s.contains("الحفظ") || s.contains("حفظ الاجتماع") => "save",
        _ if s.contains("حد النسخة") => "size",
        _ => "unknown",
    }
}
pub fn report(s: String) -> V {
    json!({"code":code(&s),"error":s})
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn provider_failures_are_not_interchangeable() {
        for (payload, kind) in [
            (
                json!({"codexErrorInfo":"usageLimitExceeded","message":"private"}),
                "quota",
            ),
            (
                json!({"message":"unsupported reasoning.effort for selected model"}),
                "effort",
            ),
            (
                json!({"status":"failed","error":{"code":429,"message":"private"}}),
                "rate",
            ),
            (
                json!({"status":"ERROR","response":"quota exhausted"}),
                "quota",
            ),
            (json!({"stopReason":"refusal"}), "refused"),
            (json!({"stopReason":"max_tokens"}), "truncated"),
            (json!({"stopReason":"cancelled"}), "cancelled"),
            (
                json!({"is_error":true,"result":"Not logged in. Please run /login"}),
                "auth",
            ),
            (
                json!({"message":"network connection error private"}),
                "network",
            ),
            (json!({"message":"context window exceeded"}), "context"),
            (
                json!({"message":"private","usage":{"max_tokens":429}}),
                "unknown",
            ),
            (json!({"message":"rate limit reached"}), "rate"),
            (
                json!({"message":"task 1442940199 failed: not available"}),
                "unknown",
            ),
            (json!({"message":"hit your limit, retry later"}), "quota"),
            (json!({"message":"input token limit reached"}), "unknown"),
            (
                json!({"message":"HTTP/1.1 503 Service unavailable"}),
                "busy",
            ),
            (json!({"message":"you reached your destination"}), "unknown"),
        ] {
            let res = report(event(&payload));
            assert_eq!(res["code"], kind, "{payload}");
            assert!(!res.to_string().contains("private"))
        }
    }
}
