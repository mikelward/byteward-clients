import { Type } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, map, of } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SelectComponent } from "@bitwarden/components";
import { CredentialGeneratorService } from "@bitwarden/generator-core";

import { PassphraseSettingsComponent } from "./passphrase-settings.component";
import { PasswordSettingsComponent } from "./password-settings.component";

type Settings = { startCharacter?: string };

/** Byteward: the "Start with" setting of passwords and passphrases */
describe.each<[string, Type<unknown>, object]>([
  ["PasswordSettingsComponent", PasswordSettingsComponent, { length: 14, lowercase: true }],
  ["PassphraseSettingsComponent", PassphraseSettingsComponent, { numWords: 6 }],
])("%s start character", (_, component, initial) => {
  let fixture: ComponentFixture<unknown>;
  let settings: BehaviorSubject<Settings>;
  let saved: Settings[];

  beforeEach(async () => {
    settings = new BehaviorSubject<Settings>(initial);
    saved = [];
    settings.subscribe((value) => saved.push(value));
    const withConstraints$ = settings.pipe(map((state) => ({ state, constraints: {} })));

    await TestBed.configureTestingModule({
      imports: [component],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: mock<LogService>() },
        {
          provide: CredentialGeneratorService,
          useValue: {
            settings: async () => Object.assign(settings, { withConstraints$ }),
            policy$: () => of({ constraints: {} }),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(component);
    fixture.componentRef.setInput("account", { id: "user-id" });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  function choose(label: string) {
    const select: SelectComponent<string> = fixture.debugElement.query(
      By.directive(SelectComponent),
    ).componentInstance;
    const list = select.select();
    list.open();
    list.select(list.itemsList.items.find((item) => item.label === label)!);
    fixture.detectChanges();
  }

  it("is cleared when the settings no longer have it", () => {
    choose("/");
    settings.next(initial);
    fixture.detectChanges();

    const select = fixture.debugElement.query(By.directive(SelectComponent));
    expect(select.nativeElement.textContent).toContain("startWithNone");
  });

  it("is saved once each time it is chosen", () => {
    choose("/");
    choose("startWithNone");

    expect(saved.slice(1).map((value) => value.startCharacter)).toEqual(["/", ""]);
    expect(saved.at(-1)).toMatchObject(initial);
  });
});
