package io.nicheblog.dreamdiary.global.util;

import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/** 정규식 재사용 전의 표시 HTML·경계·동시 호출 결과를 가상 자료로 고정한다. */
class MarkdownPatternReuseTest {
    private static final String FIXTURE_PHRASE = "(잘 기억이 안 난다.)";
    private static final String FIXTURE_AT_LIMIT = "x".repeat(3000);
    private static final String FIXTURE_OVER_LIMIT = "x".repeat(3001);
    private static final int FIXTURE_WORKERS = 8;
    private static final int FIXTURE_TASKS = 64;
    private static final List<Fixture> FIXTURE_HTML = List.of(
            new Fixture("inline", "<p>--가상 A-- !!가상 B!! __가상 C__ ||가상 D|| &lt;@&gt;가상 E.</p>",
                    "<p><span class=\"md-text-muted\">-가상 A-</span> <span class=\"md-text-danger\">가상 B</span> <u>가상 C</u> <span class=\"md-text-muted fw-bold border-end border-2 border-gray-400 pe-5 me-3\">가상 D</span> <span class=\"md-text-muted\">@가상 E.</span></p>"),
            new Fixture("mixed quotes", "<p>\"__가상 대화__” 『!!가상 인용!!』</p>",
                    "<p><span class=\"md-text-dialog\">“<u>가상 대화</u>”</span> <span class=\"md-text-dialog\">『<span class=\"md-text-danger\">가상 인용</span>』</span></p>"),
            new Fixture("nested tags and escaped text", "<p><span data-fixture=\"A\">!!__가상 중첩__!!</span> &amp; &lt;span&gt;</p>",
                    "<p><span data-fixture=\"A\"><span class=\"md-text-danger\"><u>가상 중첩</u></span></span> &amp; &lt;span&gt;</p>"),
            new Fixture("pre exclusion and HTML parsing", "<pre>!!가상 코드!!</pre><p>__가상 본문__ <pre>!!가상 제외!!</pre></p>",
                    "<pre>!!가상 코드!!</pre>\n<p><u>가상 본문</u></p>\n<pre>!!가상 제외!!</pre>\n<p></p>"),
            new Fixture("list", "<ul><li>__가상 항목__</li><li>&nbsp;- 가상 여백</li></ul>",
                    "<ul>\n <li><u>가상 항목</u></li>\n <li class=\"my-2\">&nbsp;- 가상 여백</li>\n</ul>"),
            new Fixture("table", "<table><tbody><tr><td><p>((가상 셀))</p></td></tr></tbody></table>",
                    "<table>\n <tbody>\n  <tr>\n   <td>\n    <p><span class=\"md-text-noti\">가상 셀</span></p></td>\n  </tr>\n </tbody>\n</table>"),
            new Fixture("horizontal rule", "<p>---</p>", "<p>\n <hr></p>"),
            new Fixture("dialog boundary", "<p>\"가상 질문?\" 뒤 가상 문장.</p>",
                    "<p><span class=\"md-text-dialog\">“가상 질문?”</span> 뒤 가상 문장.</p>"),
            new Fixture("line break", "<p>!!가상 첫줄\n둘째줄!!</p>", "<p>!!가상 첫줄 둘째줄!!</p>"),
            new Fixture("empty", "", ""),
            // 기존 고정 문구의 재귀 처리와 깊이 상한도 이번 성능 변경에서 보존한다.
            new Fixture("fixed phrase depth", "<p>가상 고정 " + FIXTURE_PHRASE + " 끝</p>",
                    "<p>가상 고정 " + "<span class=\"md-text-muted\">".repeat(33) + FIXTURE_PHRASE + "</span>".repeat(33) + " 끝</p>")
    );

    @Test void preservesCompleteHtmlForExistingRenderingCases() {
        for (Fixture fixture : FIXTURE_HTML) {
            assertEquals(fixture.expected(), MarkdownUtils.markdown(fixture.input()), fixture.name());
        }
    }

    @Test void preservesTextNullLengthBoundariesAndUnclosedMarkers() {
        assertNull(MarkdownUtils.procText(null));
        assertEquals("", MarkdownUtils.procText(""));
        assertEquals("<u>" + FIXTURE_AT_LIMIT + "</u>", MarkdownUtils.procText("__" + FIXTURE_AT_LIMIT + "__"));
        assertEquals("__" + FIXTURE_OVER_LIMIT + "__", MarkdownUtils.procText("__" + FIXTURE_OVER_LIMIT + "__"));
        assertEquals("!!가상 미완성 __", MarkdownUtils.procText("!!가상 미완성 __"));
    }

    @Test void concurrentCallsKeepMatchersAndGeneratedHtmlIndependent() throws Exception {
        final var executor = Executors.newFixedThreadPool(FIXTURE_WORKERS);
        final var start = new CountDownLatch(1);
        try {
            final var tasks = new ArrayList<Callable<Void>>();
            for (int task = 0; task < FIXTURE_TASKS; task++) {
                final int offset = task;
                tasks.add(() -> {
                    assertTrue(start.await(10, TimeUnit.SECONDS));
                    for (int index = 0; index < FIXTURE_HTML.size(); index++) {
                        final Fixture fixture = FIXTURE_HTML.get((index + offset) % FIXTURE_HTML.size());
                        assertEquals(fixture.expected(), MarkdownUtils.markdown(fixture.input()), fixture.name());
                    }
                    return null;
                });
            }
            final var futures = tasks.stream().map(executor::submit).toList();
            start.countDown();
            for (var future : futures) future.get(30, TimeUnit.SECONDS);
        } finally {
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(10, TimeUnit.SECONDS));
        }
    }

    /** 입력과 기대 HTML을 함께 보관하는 가상 회귀 자료. */
    private record Fixture(String name, String input, String expected) {}
}
