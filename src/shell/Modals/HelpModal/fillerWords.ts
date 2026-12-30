import type { Locale } from '@/i18n';

/**
 * Words that say nothing about which setting is meant. Only words of three
 * letters or more: the loose search leaves out the shorter ones by itself.
 * In Chinese and Japanese the words of a setting are looked for inside the
 * query, so only the ones that are part of any sentence are here.
 */
export const FILLER_WORDS: Readonly<Record<Locale, string>> = {
  en: 'the and for are was were can could how has have had not with without this that these those too very more don doesn didn isn aren won wont cant dont doesnt does did want need please add change make get put set use using turn switch off out from into when what why where which will would should your its his our you they them there here all any some just only but also than then',
  de: 'der die das den dem des ein eine einen einem einer eines und oder ist sind war mein meine meinen meiner meinem dein ich wir man nicht kein keine mit ohne von vom zum zur für auf aus bei wie was wann warum kann können möchte will soll muss sehr mehr noch nur auch sich machen mache ändern hinzufügen hinzu einstellen geht hat haben wird werden',
  nl: 'het een van voor met zonder mijn jouw dit dat deze die niet geen wel ook naar uit aan bij hoe wat waarom waar kan kunnen wil willen moet zijn was heeft hebben worden wordt maak maken verander veranderen wijzig wijzigen toevoegen instellen meer veel heel gaat',
  es: 'los las una unos unas del mis sus con sin por para que como cuando donde porque está son muy más puede puedo quiero necesito hacer hace cambiar añadir agregar poner ajustar demasiado este esta esto ese eso hay',
  'pt-BR':
    'uma uns umas dos das nos nas meu minha meus minhas seu sua com sem por para que como quando onde porque está são não muito mais pode posso quero preciso fazer faz mudar alterar adicionar colocar ajustar este esta isto esse essa isso',
  fr: 'les des une mon mes ton ses est sont pas plus que qui pour par avec sans dans sur aux comment pourquoi quoi quand peut peux veux faut faire fait mettre changer ajouter modifier régler rendre trop très cette ces avoir être',
  it: 'gli una uno del dello della dei delle degli nel nella mio mia miei mie con senza per che come quando dove perché sono non più molto troppo può posso voglio devo fare cambiare aggiungere modificare mettere impostare questo questa alla dal sul',
  nb: 'den det min mitt mine din som med uten for til fra ikke hvordan hva hvorfor når hvor kan vil må skal har gjøre gjør endre legge sett mer veldig altfor bli blir',
  uk: 'мій моя моє мої які щоб чому коли для без від над під при цей дуже можна можу хочу треба потрібно зробити робити змінити додати встановити поставити його вона вони але або надто занадто',
  sv: 'den det ett min mitt mina din och som med utan för till från inte hur vad varför när var kan vill måste ska har göra gör ändra lägga lägg mer mycket väldigt att blir',
  ja: '例 内 後',
  pl: 'mój moja moje jak czemu dlaczego kiedy gdzie dla bez nad pod przy jest nie się ten tego bardzo zbyt można mogę chcę trzeba zrobić robić zmienić dodać ustawić aby żeby lub ale',
  'zh-CN': '向 按 与 在 中 后 带 或 约 第 共 将 片',
  cs: 'můj moje jak proč kdy kde pro bez nad pod při jsou není ten tato toto velmi příliš může můžu chci musím udělat dělat změnit přidat nastavit aby nebo ale',
  ko: '어떻게 너무 하는 방법 변경 추가 만들기 하기 설정 바꾸기 싶어요 해주세요 맞아요 않아요',
  ka: 'ჩემი როგორ რატომ სად როცა არის რომ ძალიან უფრო შეიძლება მინდა გავაკეთო შეცვლა დამატება',
};
