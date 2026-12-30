import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  input,
  OnInit,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule } from "@angular/forms";

import {
  CardComponent,
  RadioButtonModule,
  SectionComponent,
  SectionHeaderComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** A vault a new item can go in. The user's own vault has no ID. */
export interface VaultOption {
  id: string | null;
  name: string;
}

/** A radio group can't have an option for `null`, so it stands for the user's own vault. */
const OWN_VAULT = "";

/** Lets the user choose the vault for a new item with one click. */
@Component({
  selector: "vault-vault-choice",
  template: `
    <bit-section>
      <bit-section-header>
        <h2 bitTypography="h6" id="vault-choice-heading">{{ "vault" | i18n }}</h2>
      </bit-section-header>
      <bit-card [formGroup]="form">
        <bit-radio-group
          formControlName="vault"
          [block]="true"
          role="radiogroup"
          aria-labelledby="vault-choice-heading"
          class="!tw-mb-0"
        >
          @for (vault of vaults(); track vault.id) {
            <bit-form-control disableMargin>
              <input type="radio" bitRadio [value]="vault.id ?? ownVault" />
              <bit-label>{{ vault.name }}</bit-label>
            </bit-form-control>
          }
        </bit-radio-group>
      </bit-card>
    </bit-section>
  `,
  imports: [
    CardComponent,
    I18nPipe,
    RadioButtonModule,
    ReactiveFormsModule,
    SectionComponent,
    SectionHeaderComponent,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VaultChoiceComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  readonly vaults = input.required<VaultOption[]>();
  /** Holds the ID of the organization that owns the vault, or `null` for the user's own vault. */
  readonly control = input.required<AbstractControl<string | null>>();

  protected readonly ownVault = OWN_VAULT;
  protected readonly form = new FormGroup({
    vault: new FormControl(OWN_VAULT, { nonNullable: true }),
  });

  ngOnInit() {
    const control = this.control();
    const selected = this.form.controls.vault;
    selected.setValue(control.value ?? OWN_VAULT);

    control.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => selected.setValue(id ?? OWN_VAULT, { emitEvent: false }));
    selected.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => control.setValue(id || null));
  }
}
