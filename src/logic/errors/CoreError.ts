/**
 * Structured error — Result ve Guard'ın v2 hata modeli.
 *
 * Faz 2'de Result<T, E> generic parametresi bu interface'i extend edecek.
 * Localization presentation katmanında code + params'a göre yapılır; bu katmanda olmaz.
 */
export interface CoreError {
  /** Makine tarafından okunabilir hata kodu (örn. "VALIDATION_REQUIRED") */
  readonly code: string;
  /** Localization için parametreler — kullanıcı mesajı üretmek presentation'ın sorumluluğu */
  readonly params?: Readonly<Record<string, string | number | boolean>>;
  /**
   * Teknik iç hata (stack trace, DB error vb.)
   * HTTP response'a veya kullanıcıya asla taşınmaz.
   */
  readonly cause?: unknown;
}
