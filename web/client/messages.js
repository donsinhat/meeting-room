// English for every message the program can send. The program answers in Arabic, so meetings saved
// earlier can be read in either language too. A test fails when a message is missing here.
const programEnglish = {
  "المرفق غير متاح.": "The attachment is unavailable.",
  "تعذّرت قراءة الملف.": "Could not read the file.",
  "الملف غير متاح.": "The file is unavailable.",
  "المشروع غير متاح.": "The project is unavailable.",
  "تعذّر تأكيد اشتراك Muse Code. سجّل الدخول بأمر muse login وتحقق من الاشتراك بأمر muse usage ثم حدّث النماذج.":
    "Could not confirm a Muse Code subscription. Run muse login, check your plan with muse usage, then refresh models.",
  "حدّث أداة Muse Code ثم أعد تحديث قائمة النماذج.": "Update Muse Code, then refresh models.",
  "مشاركة Muse نصية. اختر مشاركًا آخر لفتح الرابط في المتصفح.":
    "Muse replies in text. Choose another participant to open this link in a browser.",
  "الرابط خارج التطبيق المحلي": "This link is outside the local app.",
  "تعذّر تحديد مجلد البرنامج": "Could not find the app folder.",
  "أداة المتصفح غير مثبتة بجوار ملف التشغيل.": "The browser folder is missing beside the app.",
  "تعذّر تحديد المشاركين": "Could not determine the participants.",
  "تعذّر إنشاء جلسة المتصفح": "Could not create the browser session.",
  "تعذّر تهيئة الجلسة": "Could not prepare the session.",
  "تعذّر إنشاء الاجتماع": "Could not create the meeting.",
  "تعذّر بدء جلسة خاصة": "Could not start a private session.",
  "انتهت جلسة المتصفح": "The browser session has ended.",
  "هذه العملية غير متاحة في جلسة المتصفح المنفصلة.":
    "This is unavailable in an isolated browser session.",
  "تعذّر قراءة فهرس النماذج. لم يُعدّل السجل.":
    "Could not read the model list. Your history was not changed.",
  "لم تعلن الأداة عن نماذج صالحة.": "The tool listed no usable models. Check that you are signed in.",
  "تعذّر حفظ قائمة النماذج": "Could not save the model list.",
  "تعذّر تشغيل Whisper المحلي. تحقق من النموذج ومكتبات الصوت.":
    "Could not start local Whisper. Check its model and libraries.",
  "انقطع اتصال الإملاء المحلي.": "The local dictation connection closed.",
  "انتهت مهلة الإملاء.": "Dictation timed out.",
  "الإملاء المحلي مشغول.": "Local dictation is busy.",
  "انتهت مدة الإملاء.": "The dictation time limit was reached.",
  "التسجيل قصير جدًا.": "The recording is too short.",
  "توقّف المزوّد دون تحديد السبب. جرّب هذا المشارك وحده.":
    "The provider stopped without giving a reason. Try this participant alone.",
  "انتهى الطلب بلا نص. لم يُبلّغ المزوّد عن نفاد الحصة.":
    "The request ended without text. The provider did not report a usage limit.",
  "غير مثبّتة على هذا الكمبيوتر.": "Not installed on this computer.",
  "تعذّر بدء جلسة المشارك. تحقق من تشغيل أداة المزوّد.":
    "Could not start this participant. Check that the provider's tool runs.",
  "انتهت مهلة الاتصال بالمزوّد. أعد المحاولة عند استقرار الاتصال.":
    "The provider timed out. Try again when the connection is stable.",
  "لم تكتمل خطوة الأداة. أعد المحاولة بطلب محدّد.": "A tool step did not finish. Try a narrower request.",
  "تعذّر تأكيد صلاحية أداة المتصفح لهذه الجلسة.":
    "The browser tool could not be confirmed for this session.",
  "وصلت هذه المداخلة إلى 12 خطوة على المشروع. حدّد ملفًا أو جزءًا أصغر.":
    "This reply reached 12 project steps. Point to a file or a smaller part.",
  "لم يصل طلب المشروع بصيغة واضحة. لم تُنفّذ الخطوة الملتبسة.":
    "The project request was unclear. The ambiguous step was not carried out.",
  "تجاوزت الرسالة سعة السياق. اختصر المراجع أو ابدأ اجتماعًا جديدًا.":
    "The message is too long for the model. Shorten the references or start a new meeting.",
  "توقف الرد بسبب طوله. اطلب جزءًا أصغر.": "The reply was cut off by its length. Ask for a smaller part.",
  "أبلغ المزوّد بوصول الحساب لحد الاستخدام. راجع الحصة أو اختر مشاركًا آخر.":
    "The provider reports that your account reached its usage limit. Check it or choose another participant.",
  "المزوّد يقيّد عدد الطلبات مؤقتًا. انتظر قليلًا قبل إعادة المحاولة.":
    "The provider is limiting requests for now. Wait a little before trying again.",
  "تعذّر التحقق من تسجيل الدخول. سجّل الدخول لأداة المزوّد ثم حدّث القائمة.":
    "Sign-in could not be confirmed. Sign in to the provider's tool, then refresh the list.",
  "مستوى التفكير غير مدعوم لهذا النموذج. غيّره من بطاقة المشارك.":
    "This model does not support that reasoning effort. Change it on the participant card.",
  "هذا النموذج غير متاح للحساب. حدّث القائمة أو اختر نموذجًا آخر.":
    "This model is not available to your account. Refresh the list or choose another.",
  "لم يسمح المزوّد بهذا الطلب. راجع الصلاحيات أو صياغة السؤال.":
    "The provider did not allow this request. Check permissions or rephrase it.",
  "أُلغي طلب المشارك.": "The request was cancelled.",
  "خدمة المزوّد مشغولة مؤقتًا. جرّب لاحقًا.": "The provider is busy. Try later.",
  "تعذّر الاتصال بخدمة المزوّد. تحقق من الشبكة.": "Could not reach the provider. Check your network.",
  "نموذج غير معروف": "Unknown model.",
  "توقفت أداة المزوّد. ستُستعاد الجلسة من سجل الغرفة مع الطلب القادم.":
    "The provider's tool stopped. The next request restores the session from the meeting.",
  "النموذج غير متاح حاليًا. حدّث القائمة من الإعدادات.":
    "This model is unavailable now. Refresh the list in Settings.",
  "مزوّد غير معروف": "Unknown provider.",
  "تغيّرت قائمة النماذج، حدّث الصفحة.": "The model list changed. Reload the page.",
  "جهد غير معروف": "Unknown reasoning effort.",
  "جهد غير مدعوم": "Unsupported reasoning effort.",
  "تعذّر فتح جلسة Gemini": "Could not open a Gemini session.",
  "تعذّر فتح جلسة Codex": "Could not open a Codex session.",
  "الرسالة كبيرة": "The message is too large.",
  "قراءة فقط": "Read only.",
  "تم حفظ التعديل": "Change saved",
  "طلب غير صالح": "Invalid request.",
  "تغيّرت هوية جلسة المشارك. أعد المحاولة لبدء جلسة جديدة.":
    "This participant's session changed. Try again to start a new one.",
  "تعذّر قراءة نماذج Codex": "Could not read the Codex models.",
  "تعذّر متابعة القائمة": "Could not read the rest of the list.",
  "تعذّر قراءة الرد.": "Could not read the reply.",
  "تعذرت قراءة السجل": "Could not read the meetings.",
  "السجل تغيّر في نافذة ثانية. انسخ مسودتك وأعد تحميل الصفحة.":
    "Another window changed the meetings. Copy your draft and reload.",
  "سجل غير صالح": "The meeting data is invalid.",
  "تجاوز سجل الغرف حد النسخة المحلية": "The meetings reached the local size limit.",
  "تعذّر حفظ الاجتماع": "Could not save the meeting.",
  "طلب غير معروف": "Unknown request.",
  "انتهت مهلة الرد": "The reply timed out.",
  "تعذّر فتح مستكشف ويندوز. الصق مسار المجلد.": "Could not open Windows Explorer. Paste the folder path.",
  "نافذة اختيار المجلد مفتوحة بالفعل.": "A folder picker is already open.",
  "تعذّر تشغيل منتقي المجلدات": "Could not start the folder picker.",
  "تعذّر الاتصال بمنتقي المجلدات": "Could not reach the folder picker.",
  "المسار خارج النطاق، محمي، أو رابط غير مسموح.":
    "This path is protected, outside the folder or a link. Nothing was changed.",
  "الملف أو المجلد غير متاح.": "The file or folder is unavailable.",
  "تغيّر الملف منذ المعاينة. لم يُكتب شيء. اطلب معاينة جديدة.":
    "The file changed after the preview. Nothing was saved. Request a new preview.",
  "يلزم ملف نصي حتى ٢ ميجابايت": "Only text files up to 2 MB can be read.",
  "الملف ليس نص UTF-8": "The file is not UTF-8 text.",
  "ملف كبير أو غير نصي": "The file is too large or not text.",
  "اكتب مسارًا محليًا كاملًا مثل C:\\Projects\\MyGame":
    "Enter a full local path such as C:\\Projects\\MyGame",
  "اختر مجلد مشروع محددًا": "Choose a specific project folder.",
  "اكتب عبارة بحث": "Enter something to search for.",
  "قراءة فقط. لا تعدّل الملف.": "Read only. The file was not changed.",
  "نص جديد غير صالح": "The new text is invalid.",
  "الملف موجود بالفعل": "The file already exists.",
  "حدد النص القديم": "The text to replace is missing.",
  "يلزم مقطع مطابق وفريد. اقرأ الملف مجددًا.":
    "The text to replace must match exactly one place. Read the file again.",
  "لم يتغير النص أو تجاوز الحد": "Nothing changed, or the result is too large.",
  "عملية غير مدعومة": "Unsupported action.",
  "رُفض التعديل، لا تعد المحاولة.": "Change declined.",
  "تعذّر إنشاء ملف مؤقت": "Could not create a temporary file.",
  "تعذّر حفظ النص": "Could not save the text.",
  "تعذّر استبدال الملف": "Could not replace the file.",
  "الصق المسار الكامل.": "Paste the full path.",
  "هذه الخطوة متاحة من الكمبيوتر فقط.": "This step is only available on the computer.",
  "تعذّر إنشاء رمز آمن": "Could not create a secure code.",
  "تعذّر حفظ إعداد الجوال": "Could not save the phone setting.",
  "الدخول من الجوال غير جاهز الآن.": "Phone access is not ready yet.",
  "تعذّر رسم الباركود": "Could not draw the pairing code.",
  "تعذّر فتح رابط التطبيق في المتصفح المحلي.": "Could not open the app in the local browser.",
  "لا يوجد Chrome أو Edge متاح لتشغيل المتصفح المحلي.":
    "Chrome or Edge is needed to run the local browser.",
  "انتهت مهلة تحميل صفحة الاجتماع في المتصفح.": "The meeting page took too long to load in the browser.",
  "تعذّر تحميل بيانات جلسة المتصفح.": "The browser session could not load its data.",
  "انتهت مهلة أداة المتصفح المحلي.": "The local browser tool timed out.",
  "انقطع الاتصال بمزوّد الإملاء.": "The connection to the dictation service closed.",
  "تحقق من مفتاح المزوّد وصلاحياته في إعدادات الصوت.":
    "Check the service key and its permissions in Settings, Voice.",
  "تعذّر الوصول إلى مدير بيانات اعتماد ويندوز.": "Could not reach Windows Credential Manager.",
  "مزوّد إملاء غير معروف.": "Unknown dictation service.",
  "حفظ مفاتيح الإملاء متاح حاليًا على ويندوز.": "Dictation keys can only be saved on Windows for now.",
  "الإملاء مشغول.": "Dictation is busy.",
  "راجع الرصيد وحدود الاستخدام لدى مزوّد الإملاء.":
    "Check your balance and limits with the dictation service.",
  "تعذّر تحويل الصوت. تحقق من توفّر النموذج لدى المزوّد.":
    "Could not transcribe the audio. Check that the service offers this model.",
  "تجاوزت مدة التسجيل عشر دقائق.": "The recording is longer than ten minutes.",
};
