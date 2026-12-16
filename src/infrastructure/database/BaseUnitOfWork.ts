import { Result } from "../../logic/Result";
import { IUnitOfWork } from "./IUnitOfWork";

type TxState =
  | "IDLE"
  | "BEGINNING"
  | "ACTIVE"
  | "COMMITTING"
  | "ROLLING_BACK"
  | "FAILED"
  | "UNKNOWN";

/**
 * Base Unit of Work Implementation
 * Abstract class — her ORM için extend edilmeli.
 *
 * Durum makinesi:
 *   IDLE → BEGINNING → ACTIVE → COMMITTING → IDLE (başarılı)
 *                             ↘ ROLLING_BACK → IDLE (rollback)
 *                             ↘ UNKNOWN (commit belirsiz — driver exception)
 *   Herhangi bir adımda FAILED (kurtarılamaz hata)
 */
export abstract class BaseUnitOfWork implements IUnitOfWork {
  private _state: TxState = "IDLE";

  public isActive(): boolean {
    return this._state === "ACTIVE";
  }

  public getState(): TxState {
    return this._state;
  }

  async begin(): Promise<Result<void>> {
    if (this._state !== "IDLE") {
      return Result.fail(`Cannot begin: transaction is in state '${this._state}'`);
    }

    this._state = "BEGINNING";
    try {
      const result = await this.beginTransaction();
      if (result.isSuccess) {
        this._state = "ACTIVE";
      } else {
        this._state = "IDLE";
      }
      return result;
    } catch (err) {
      this._state = "FAILED";
      return Result.fail(`Begin threw: ${err}`);
    }
  }

  async commit(): Promise<Result<void>> {
    if (this._state !== "ACTIVE") {
      return Result.fail(`Cannot commit: transaction is in state '${this._state}'`);
    }

    this._state = "COMMITTING";
    let commitResult: Result<void>;
    try {
      commitResult = await this.commitTransaction();
    } catch (commitErr) {
      // commit atıldı — sonuç belirsiz (commit olmuş olabilir)
      this._state = "UNKNOWN";
      return Result.fail(`Commit threw (state unknown): ${commitErr}`);
    }

    if (commitResult.isSuccess) {
      this._state = "IDLE";
      return commitResult;
    }

    // commit başarısız — rollback dene; her iki hatayı sakla
    this._state = "ROLLING_BACK";
    let rollbackError: string | undefined;
    try {
      const rbResult = await this.rollbackTransaction();
      if (rbResult.isFailure) {
        this._state = "FAILED";
        rollbackError = String(rbResult.error);
      } else {
        this._state = "IDLE";
      }
    } catch (e) {
      this._state = "FAILED";
      rollbackError = String(e);
    }
    const commitMsg = rollbackError
      ? `Commit failed: ${commitResult.error}. Rollback also failed: ${rollbackError}`
      : `Commit failed: ${commitResult.error}`;
    return Result.fail(commitMsg);
  }

  async rollback(): Promise<Result<void>> {
    if (this._state !== "ACTIVE" && this._state !== "COMMITTING") {
      return Result.fail(`Cannot rollback: transaction is in state '${this._state}'`);
    }

    this._state = "ROLLING_BACK";
    try {
      const result = await this.rollbackTransaction();
      this._state = result.isFailure ? "FAILED" : "IDLE";
      return result;
    } catch (err) {
      this._state = "FAILED";
      return Result.fail(`Rollback threw: ${err}`);
    }
  }

  /**
   * Transaction içinde iş yap — auto commit/rollback.
   *
   * - work() Result.fail döndürürse: rollback, work sonucu döner
   * - work() exception atarsa: rollback, operationError + rollbackError birlikte döner
   * - commit başarısız: rollback denenir, hata döner
   */
  async execute<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
    const beginResult = await this.begin();
    if (beginResult.isFailure) {
      return Result.fail(beginResult.error!);
    }

    let workResult: Result<T>;
    try {
      workResult = await work();
    } catch (workErr) {
      const { rollbackError } = await this.safeRollback();
      const msg = rollbackError
        ? `Operation failed: ${workErr}. Rollback also failed: ${rollbackError}`
        : `Operation failed: ${workErr}`;
      return Result.fail(msg);
    }

    if (workResult.isSuccess) {
      const commitResult = await this.commit();
      if (commitResult.isFailure) {
        return Result.fail(`Commit failed: ${commitResult.error}`);
      }
      return workResult;
    }

    // work() başarısız — rollback; orijinal hata ve rollback hatası birlikte döner
    const { rollbackError } = await this.safeRollback();
    if (rollbackError) {
      return Result.fail(`${workResult.error}. Rollback also failed: ${rollbackError}`);
    }
    return workResult;
  }

  private async safeRollback(): Promise<{ rollbackError?: string }> {
    try {
      const r = await this.rollback();
      return r.isFailure ? { rollbackError: r.error as string } : {};
    } catch (e) {
      return { rollbackError: String(e) };
    }
  }

  protected abstract beginTransaction(): Promise<Result<void>>;
  protected abstract commitTransaction(): Promise<Result<void>>;
  protected abstract rollbackTransaction(): Promise<Result<void>>;
}
