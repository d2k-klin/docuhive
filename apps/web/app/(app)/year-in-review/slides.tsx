import {
  BadgeCheck,
  BookOpenCheck,
  BriefcaseBusiness,
  CarFront,
  House,
  Sparkles,
} from "lucide-react";
import type { components } from "@/lib/api/schema";

export type Review = components["schemas"]["YearReview"];
export const events = {
  home: { text: "Bought a home", icon: House },
  loan: { text: "Paid off a loan", icon: BadgeCheck },
  car: { text: "Bought a car", icon: CarFront },
  education: { text: "Completed a course", icon: BookOpenCheck },
  job: { text: "Started a new job", icon: BriefcaseBusiness },
};
export type Kind = keyof typeof events;
export type Moment = { text: string; kind?: Kind };
const months =
  "January February March April May June July August September October November December".split(
    " ",
  );

// The downloaded file uses exactly the same artwork and typography as the preview.
export const styles = `
.yr-slide {
  --night:#191744; --cream:#fffae9; --gold:#ffcf56; --pink:#ff907e;
  --sky:#bcb2ff; --mint:#77e4c7; --blue:#3935ad;
  container-type:inline-size; aspect-ratio:16/9; overflow:hidden; position:relative;
  background:var(--night); color:var(--cream);
  font-family:Arial, sans-serif; line-height:1.08; isolation:isolate;
}
.yr-slide[data-tone="1"] {background:var(--mint);color:var(--night)}
.yr-slide[data-tone="2"] {background:var(--sky);color:var(--night)}
.yr-slide[data-tone="3"] {background:var(--gold);color:var(--night)}
.yr-slide[data-tone="4"] {background:var(--blue)}
.yr-slide .yr-art {position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.yr-slide .yr-tag {position:absolute;top:10%;left:6%;right:6%;display:flex;justify-content:space-between;font-size:2cqw;letter-spacing:.09em;text-transform:uppercase;font-weight:bold}
.yr-slide .yr-copy {position:absolute;left:6%;top:48%;transform:translateY(-50%);width:62%;overflow-wrap:anywhere;text-wrap:balance}
.yr-slide strong {display:block;font-size:9cqw;font-weight:800;letter-spacing:-.05em;line-height:1.02}
.yr-slide .yr-copy span {display:block;margin-top:2cqw;font-size:3cqw;line-height:1.24}
.yr-slide .yr-badge {position:absolute;right:7%;top:27%;display:grid;place-items:center;transform:rotate(9deg);width:21%;aspect-ratio:1;border-radius:50%;background:var(--cream);color:var(--night);box-shadow:0 1.4cqw 0 var(--night)}
.yr-slide .yr-badge svg {width:57%;height:57%}
.yr-slide img {position:absolute;right:3%;bottom:3%;width:32%;height:68%;object-fit:contain}
.yr-slide .yr-months {display:flex;position:absolute;bottom:10%;left:6%;width:88%;height:39%;gap:1.4cqw;align-items:end}
.yr-months div {display:grid;flex:1;justify-items:center;gap:.55cqw;font-size:1.95cqw;font-weight:bold}
.yr-months i {width:100%;background:var(--night);border-radius:1cqw 1cqw 0 0}
`;

function Landscape({ sun }: { sun: boolean }) {
  return (
    <svg className="yr-art" aria-hidden="true" viewBox="0 0 960 540">
      {sun && (
        <>
          {Array.from({ length: 22 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${(i * 360) / 22} 784 344)`}
              d="M784 344l-16 -224h32z"
              fill="var(--gold)"
              opacity=".16"
            />
          ))}
          <circle cx="784" cy="344" r="127" fill="var(--gold)" />
          <path
            d="M652 350h264m-258 21h250m-242 21h230m-214 21h201"
            stroke="var(--pink)"
            strokeWidth="10"
          />
        </>
      )}
      <path
        d="M0 462Q170 380 333 433T686 415Q840 354 960 366V540H0"
        fill="var(--pink)"
      />
      <path
        d="M0 420Q133 425 280 475T666 455Q859 383 960 412V540H0"
        fill="var(--blue)"
      />
      <path
        d="M0 490Q130 460 291 505T650 502Q836 439 960 470V540H0"
        fill="var(--mint)"
      />
      <g fill="currentColor">
        {[
          [658, 127, 1],
          [564, 76, 0.5],
          [887, 168, 0.62],
          [614, 367, 0.6],
        ].map(([x, y, s]) => (
          <path
            key={x}
            transform={`translate(${x} ${y}) scale(${s})`}
            d="M0 -26Q2 -2 23 0Q2 2 0 26Q-2 2 -23 0Q-2 -2 0 -26"
          />
        ))}
      </g>
    </svg>
  );
}

export function slides(data: Review, moments: Moment[], mascot?: string) {
  const { year, monthly, pages, counted, categories, previous } = data;
  const total = monthly.reduce((a, b) => a + b, 0);
  const peak = Math.max(...monthly);
  const month = months[monthly.indexOf(peak)];
  const activeMonths = monthly.filter((n) => n > 0).length;
  // The download embeds the local artwork as a data URL with no image service.
  // eslint-disable-next-line @next/next/no-img-element
  const picture = mascot && <img alt="Mr.D" src={mascot} />;
  const deck = [
    {
      label: "A year to remember",
      tone: 0,
      body: (
        <>
          <Landscape sun={!mascot} />
          <div className="yr-copy">
            <strong style={{ fontSize: "17cqw" }}>{year}</strong>
            <span>Our year in review</span>
          </div>
          {picture}
        </>
      ),
    },
  ];
  if (total) {
    const details = [];
    if (counted)
      details.push(
        `${pages.toLocaleString("en")} known ${pages === 1 ? "page" : "pages"}`,
      );
    if (categories)
      details.push(
        `${categories} ${categories === 1 ? "category" : "categories"}`,
      );
    deck.push({
      label: `Our archive · through ${data.through}`,
      tone: 1,
      body: (
        <>
          <Landscape sun />
          <div className="yr-copy">
            <strong>
              {total.toLocaleString("en")}
              <br />
              {total === 1 ? "document" : "documents"}
            </strong>
            <span>
              {details.join(" · ") ||
                "A little more of our story, safely filed."}
            </span>
            {previous > 0 && (
              <span>
                {previous.toLocaleString("en")} in the same period of {year - 1}
              </span>
            )}
          </div>
        </>
      ),
    });
    deck.push({
      label: "The year by month",
      tone: 2,
      body: (
        <>
          <div className="yr-copy" style={{ top: "30%", width: "88%" }}>
            <strong style={{ fontSize: "5.1cqw" }}>{month} in focus</strong>
            <span>
              {peak} {peak === 1 ? "document" : "documents"} · {activeMonths}{" "}
              active {activeMonths === 1 ? "month" : "months"}
            </span>
          </div>
          <div className="yr-months">
            {monthly.map((n, i) => (
              <div key={i} role="img" aria-label={`${months[i]} · ${n}`}>
                {n}
                <i style={{ height: `${(n / peak) * 15}cqw` }} />
                {months[i].slice(0, 3)}
              </div>
            ))}
          </div>
        </>
      ),
    });
  }
  moments.forEach(({ text, kind }, i) => {
    const Icon = kind ? events[kind].icon : Sparkles;
    deck.push({
      label: kind ? "A milestone to celebrate" : "A moment to remember",
      tone: [3, 4, 1, 2][i % 4],
      body: (
        <>
          <Landscape sun={false} />
          <div className="yr-copy">
            <strong
              style={{
                fontSize:
                  text.length > 52
                    ? "3.8cqw"
                    : text.length > 24
                      ? "5.5cqw"
                      : "7.2cqw",
              }}
            >
              {text}
            </strong>
          </div>
          <div className="yr-badge">
            <Icon strokeWidth={1.6} aria-hidden="true" />
          </div>
        </>
      ),
    });
  });
  deck.push({
    label: `Cheers to ${year}!`,
    tone: 0,
    body: (
      <>
        <Landscape sun={!mascot} />
        <div className="yr-copy">
          <strong>
            Here’s to
            <br />
            {year + 1}!
          </strong>
          <span>
            Let’s celebrate how far we’ve come and dream even bigger together.
          </span>
        </div>
        {picture}
      </>
    ),
  });
  return deck.map(({ label, tone, body }, i) => (
    <article key={i} className="yr-slide" data-tone={tone}>
      <div className="yr-tag">
        <span>{label}</span>
        <span>
          {i + 1} / {deck.length}
        </span>
      </div>
      {body}
    </article>
  ));
}

export function saveDeck(root: HTMLElement, year: number) {
  // Serialize only React-rendered slides. Source links and form fields live outside this tree.
  const html = `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${year} in review</title><style>${styles}
  *{box-sizing:border-box}html{scroll-snap-type:y mandatory}body{margin:0;background:#111}
  section{display:grid;place-items:center;height:100dvh;scroll-snap-align:start}
  article{width:min(100vw,177.7777dvh)}
  @page{size:16in 9in;margin:0}
  @media print{html{scroll-snap-type:none}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}
  section{height:auto;break-after:page}section:last-child{break-after:auto}article{width:100%}}
  </style><body>${Array.from(root.querySelectorAll("article.yr-slide"), (el) => "<section>" + el.outerHTML + "</section>").join("")}</body></html>`;
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([html], { type: "text/html;charset=utf-8" }),
  );
  link.download = `year-in-review-${year}.html`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
