package io.nicheblog.dreamdiary.global.util;

import lombok.extern.log4j.Log4j2;
import org.apache.commons.text.StringEscapeUtils;
import org.apache.tika.utils.StringUtils;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.nodes.Node;
import org.jsoup.nodes.TextNode;
import org.jsoup.select.Elements;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * MarkdownUtils
 * <pre>
 *  마크다운 처리 유틸리티 모듈
 * </pre>
 * TODO:: 필요별로 유틸 분리하고 필요하면 새로 만들기
 *
 * @author nichefish
 */
@Component
@Log4j2
public class MarkdownUtils {

    /**
     * 꿈 본문 기억 불확실 표시용 고정 문구. 일반 괄호 패턴이 아니다.
     */
    private static final String DREAM_MEMORY_UNCERTAINTY_PHRASE = "(잘 기억이 안 난다.)";
    /** 저널 표시용 불변 Pattern만 공유한다. Matcher와 생성 HTML 목록은 호출마다 생성한다. */
    private static final Pattern HORIZONTAL_RULE_PATTERN = Pattern.compile("(?m)^[ \\t]*-{3,}[ \\t]*$");
    private static final Pattern CORNER_DIALOG_PATTERN = Pattern.compile("\u300e(.*?)\u300f");
    private static final Pattern MUTED_PATTERN = Pattern.compile("--(.*?)(--)");
    private static final Pattern DANGER_PATTERN = Pattern.compile("!!(.*?)!!");
    private static final Pattern UNDERLINE_PATTERN = Pattern.compile("__(.*?)__");
    private static final Pattern LEFT_BORDER_PATTERN = Pattern.compile("\\|\\|(.*?)\\|\\|");
    private static final Pattern AT_SENTENCE_PATTERN = Pattern.compile("<@>(.*?\\.)");
    private static final Pattern DREAM_MEMORY_UNCERTAINTY_PATTERN = Pattern.compile("(" + Pattern.quote(DREAM_MEMORY_UNCERTAINTY_PHRASE) + ")");
    /**
     * 커스텀 인라인 마크다운을 placeholder로 치환한 뒤, 남은 텍스트를 escape하고 HTML을 복원한다.
     *
     * <p>BEFORE: {@code !!}, {@code __}, 대화체 등을 고정 순서로만 적용해
     * 바깥 패턴이 먼저 잡히면 안쪽 마커가 escape된 채 남았다
     * (예: {@code !!__밑줄__!!} → 빨간 span 안에 리터럴 {@code __밑줄__}).</p>
     * <p>AFTER: 중첩 가능 패턴은 매치 그룹에 동일 규칙 집합을 재귀 적용한 뒤 wrap한다.
     * 바깥/안쪽 마커 순서와 무관하게 중첩 HTML이 만들어진다.
     * 동일 구분자 자기중첩(예: {@code !!a !!b!! c!!})의 non-greedy 한계는 그대로다.
     * {@code ((...))} 만 안쪽 단일 괄호 균형으로 닫아 {@code (((본문)))} 을 {@code ((}+{@code (본문)}+{@code ))} 로 취급한다.</p>
     */
    private static String procTextWithGeneratedPlaceholders(final String text, final int maxGroupLength) {
        final List<String> generatedHtmlList = new ArrayList<>();

        String part = text;
        // 수평선은 줄 단위 구조이므로 중첩 재귀 대상이 아니다.
        part = replaceGeneratedPattern(part, HORIZONTAL_RULE_PATTERN, maxGroupLength, generatedHtmlList, matcher -> "<hr>");
        part = processNestableInline(part, maxGroupLength, generatedHtmlList, 0);

        return escapeTextAndRestoreGeneratedHtml(part, generatedHtmlList);
    }

    /** 중첩 재귀 깊이 상한. maxGroupLength 안에서도 폭주 매칭을 막는다. */
    private static final int MAX_NEST_DEPTH = 32;
    /** ASCII·스마트 큰따옴표가 서로 섞인 대화체도 하나의 인용 범위로 해석한다. */
    private static final Pattern DIALOG_PATTERN = Pattern.compile("[\"\u201c](.*?)[\"\u201d]");

    /**
     * 중첩 가능한 인라인 패턴을 한 레벨씩 적용한다.
     * 각 매치의 그룹에는 동일 규칙 집합을 재귀 적용한 뒤 wrapper HTML을 만든다.
     */
    private static String processNestableInline(
            final String source,
            final int maxGroupLength,
            final List<String> generatedHtmlList,
            final int depth
    ) {
        if (source == null || source.isEmpty() || depth > MAX_NEST_DEPTH) {
            return source;
        }

        String part = source;
        part = replaceDialogPatternNested(part, DIALOG_PATTERN, "\u201c", "\u201d", maxGroupLength, generatedHtmlList, depth);
        part = replaceDialogPatternNested(part, CORNER_DIALOG_PATTERN, "\u300e", "\u300f", maxGroupLength, generatedHtmlList, depth);
        part = replaceGeneratedPattern(part, MUTED_PATTERN, maxGroupLength, generatedHtmlList, matcher -> {
            final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
            return "<span class='md-text-muted'>-" + StringEscapeUtils.escapeHtml4(nested) + "-</span>";
        });
        part = replaceGeneratedPattern(part, DANGER_PATTERN, maxGroupLength, generatedHtmlList, matcher -> {
            final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
            return "<span class='md-text-danger'>" + StringEscapeUtils.escapeHtml4(nested) + "</span>";
        });
        part = replaceGeneratedPattern(part, UNDERLINE_PATTERN, maxGroupLength, generatedHtmlList, matcher -> {
            final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
            return "<u>" + StringEscapeUtils.escapeHtml4(nested) + "</u>";
        });
        part = replaceGeneratedPattern(part, LEFT_BORDER_PATTERN, maxGroupLength, generatedHtmlList, matcher -> {
            final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
            return "<span class='md-text-muted fw-bold border-end border-2 border-gray-400 pe-5 me-3'>" + StringEscapeUtils.escapeHtml4(nested) + "</span>";
        });
        // ((...)) 는 안쪽 단일 괄호 ( ) 균형을 보고 닫는다. (((본문))) = (( + (본문) + )).
        part = replaceDoubleParenBalanced(part, maxGroupLength, generatedHtmlList, depth);
        part = replaceGeneratedPattern(part, AT_SENTENCE_PATTERN, maxGroupLength, generatedHtmlList, matcher -> {
            final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
            return "<span class='md-text-muted'>@" + StringEscapeUtils.escapeHtml4(nested) + "</span>";
        });
        part = replaceGeneratedPattern(
                part,
                DREAM_MEMORY_UNCERTAINTY_PATTERN,
                maxGroupLength,
                generatedHtmlList,
                matcher -> {
                    final String nested = processNestableInline(matcher.group(1), maxGroupLength, generatedHtmlList, depth + 1);
                    return "<span class='md-text-muted'>" + StringEscapeUtils.escapeHtml4(nested) + "</span>";
                });
        return part;
    }

    private static String replaceDialogPatternNested(
            final String source,
            final Pattern pattern,
            final String openPrefix,
            final String closeSuffix,
            final int maxGroupLength,
            final List<String> generatedHtmlList,
            final int depth
    ) {
        final Matcher matcher = pattern.matcher(source);
        final StringBuilder buffer = new StringBuilder();
        while (matcher.find()) {
            final String group = matcher.group(1);
            if (group == null || group.length() > maxGroupLength) {
                matcher.appendReplacement(buffer, Matcher.quoteReplacement(matcher.group(0)));
                continue;
            }

            final String nested = processNestableInline(group, maxGroupLength, generatedHtmlList, depth + 1);
            final String escaped = StringEscapeUtils.escapeHtml4(nested);
            final String replacement = "<span class='md-text-dialog'>" + openPrefix + escaped + closeSuffix + "</span>";
            matcher.appendReplacement(buffer, Matcher.quoteReplacement(putGeneratedHtml(generatedHtmlList, replacement)));
        }
        matcher.appendTail(buffer);
        return buffer.toString();
    }

    private static String escapeTextAndRestoreGeneratedHtml(final String text, final List<String> generatedHtmlList) {
        String escaped = StringEscapeUtils.escapeHtml4(text);
        for (int i = generatedHtmlList.size() - 1; i >= 0; i--) {
            escaped = escaped.replace(getGeneratedHtmlPlaceholder(i), generatedHtmlList.get(i));
        }
        return escaped;
    }

    private static String putGeneratedHtml(final List<String> generatedHtmlList, final String html) {
        final int idx = generatedHtmlList.size();
        generatedHtmlList.add(html);
        return getGeneratedHtmlPlaceholder(idx);
    }

    private static String getGeneratedHtmlPlaceholder(final int idx) {
        return Character.toString((char) 0) + "MD_HTML_" + idx + Character.toString((char) 0);
    }


    /**
     * {@code ((...))} 알림 강조를 치환한다.
     * 안쪽 단일 괄호 {@code ( )} 가 균형을 이룰 때까지 닫는 {@code ))} 를 찾는다.
     * 예: {@code (((본문)))} → 본문 {@code (본문)} 전체를 {@code md-text-noti} 로 감싼다.
     */
    private static String replaceDoubleParenBalanced(
            final String source,
            final int maxGroupLength,
            final List<String> generatedHtmlList,
            final int depth
    ) {
        if (source == null || source.isEmpty()) return source;

        final StringBuilder buffer = new StringBuilder(source.length());
        int i = 0;
        while (i < source.length()) {
            if (i + 1 < source.length() && source.charAt(i) == '(' && source.charAt(i + 1) == '(') {
                final int contentStart = i + 2;
                int j = contentStart;
                int parenDepth = 0;
                int closeAt = -1;
                while (j < source.length()) {
                    final char ch = source.charAt(j);
                    if (parenDepth == 0 && ch == ')' && j + 1 < source.length() && source.charAt(j + 1) == ')') {
                        closeAt = j;
                        break;
                    }
                    if (ch == '(') {
                        parenDepth++;
                        j++;
                        continue;
                    }
                    if (ch == ')') {
                        if (parenDepth > 0) parenDepth--;
                        j++;
                        continue;
                    }
                    j++;
                }
                if (closeAt >= 0) {
                    final String group = source.substring(contentStart, closeAt);
                    if (group.length() <= maxGroupLength) {
                        final String nested = processNestableInline(group, maxGroupLength, generatedHtmlList, depth + 1);
                        final String replacement = "<span class='md-text-noti'>" + StringEscapeUtils.escapeHtml4(nested) + "</span>";
                        buffer.append(putGeneratedHtml(generatedHtmlList, replacement));
                        i = closeAt + 2;
                        continue;
                    }
                }
            }
            buffer.append(source.charAt(i));
            i++;
        }
        return buffer.toString();
    }

    private static String replaceGeneratedPattern(
            final String source,
            final Pattern pattern,
            final int maxGroupLength,
            final List<String> generatedHtmlList,
            final Function<Matcher, String> replacementFactory
    ) {
        final Matcher matcher = pattern.matcher(source);
        final StringBuilder buffer = new StringBuilder();
        while (matcher.find()) {
            if (matcher.groupCount() >= 1) {
                final String group = matcher.group(1);
                if (group == null || group.length() > maxGroupLength) {
                    matcher.appendReplacement(buffer, Matcher.quoteReplacement(matcher.group(0)));
                    continue;
                }
            }

            matcher.appendReplacement(buffer, Matcher.quoteReplacement(putGeneratedHtml(generatedHtmlList, replacementFactory.apply(matcher))));
        }
        matcher.appendTail(buffer);
        return buffer.toString();
    }


    /**
     * 공통 > 마크다운 처리
     *
     * @param htmlContent Elements
     */

    /**
     * 채팅 AI 평문(마크다운 기호 포함)을 버블용 안전 HTML로 변환한다.
     *
     * <p>저널 TinyMCE HTML용 {@link #markdown(String)}과 달리, 입력은 평문이며
     * HTML은 먼저 escape한 뒤 제한된 마크다운만 태그로 복원한다.</p>
     *
     * @param plainText 저장·브로드캐스트용 평문 응답
     * @return 버블에 v-html로 넣을 HTML (빈 입력이면 "-")
     */
    public static String renderChatMarkdown(final String plainText) {
        if (StringUtils.isEmpty(plainText)) return "-";

        String text = plainText.replace("\r\n", "\n").replace('\r', '\n').trim();
        if (text.isEmpty()) return "-";

        final List<String> codeBlocks = new ArrayList<>();
        final Matcher codeBlockMatcher = Pattern.compile("(?s)```[^\\n]*\\n?(.*?)```").matcher(text);
        final StringBuffer codeBlockBuf = new StringBuffer();
        while (codeBlockMatcher.find()) {
            final String body = codeBlockMatcher.group(1) == null ? "" : codeBlockMatcher.group(1);
            final String placeholder = "%%CHAT_CODE_BLOCK_" + codeBlocks.size() + "%%";
            codeBlocks.add("<pre class=\"chat-md-pre\"><code>"
                    + StringEscapeUtils.escapeHtml4(body.trim())
                    + "</code></pre>");
            codeBlockMatcher.appendReplacement(codeBlockBuf, Matcher.quoteReplacement(placeholder));
        }
        codeBlockMatcher.appendTail(codeBlockBuf);
        text = codeBlockBuf.toString();

        text = StringEscapeUtils.escapeHtml4(text);

        text = text.replaceAll("`([^`\\n]+)`", "<code class=\"chat-md-code\">$1</code>");
        text = text.replaceAll("(?m)^######\\s+(.+)$", "<h6 class=\"chat-md-h\">$1</h6>");
        text = text.replaceAll("(?m)^#####\\s+(.+)$", "<h5 class=\"chat-md-h\">$1</h5>");
        text = text.replaceAll("(?m)^####\\s+(.+)$", "<h4 class=\"chat-md-h\">$1</h4>");
        text = text.replaceAll("(?m)^###\\s+(.+)$", "<h3 class=\"chat-md-h\">$1</h3>");
        text = text.replaceAll("(?m)^##\\s+(.+)$", "<h2 class=\"chat-md-h\">$1</h2>");
        text = text.replaceAll("(?m)^#\\s+(.+)$", "<h1 class=\"chat-md-h\">$1</h1>");
        text = text.replaceAll("\\*\\*\\*(.+?)\\*\\*\\*", "<strong><em>$1</em></strong>");
        text = text.replaceAll("\\*\\*(.+?)\\*\\*", "<strong>$1</strong>");
        text = text.replaceAll("__(.+?)__", "<strong>$1</strong>");
        text = text.replaceAll("(?<!\\*)\\*([^\\*\\n]+)\\*(?!\\*)", "<em>$1</em>");
        text = text.replaceAll("(?<!_)_([^_\\n]+)_(?!_)", "<em>$1</em>");

        text = wrapChatMarkdownBlocks(text);

        for (int i = 0; i < codeBlocks.size(); i++) {
            text = text.replace("%%CHAT_CODE_BLOCK_" + i + "%%", codeBlocks.get(i));
        }
        return text;
    }

    /**
     * escape·인라인 처리된 채팅 마크다운을 문단·목록 블록 HTML로 감싼다.
     *
     * @param escapedInlineHtml HTML-escape 및 인라인 태그 치환이 끝난 본문
     * @return 문단/목록이 감싸진 HTML
     */
    private static String wrapChatMarkdownBlocks(final String escapedInlineHtml) {
        final String[] lines = escapedInlineHtml.split("\\n", -1);
        final StringBuilder out = new StringBuilder();
        final StringBuilder paragraph = new StringBuilder();
        List<String> listItems = null;
        boolean ordered = false;

        for (final String line : lines) {
            final Matcher ul = Pattern.compile("^\\s*[-\\*\\+]\\s+(.+)$").matcher(line);
            final Matcher ol = Pattern.compile("^\\s*\\d+\\.\\s+(.+)$").matcher(line);

            if (ul.matches() || ol.matches()) {
                if (paragraph.length() > 0) {
                    out.append("<p>").append(paragraph.toString().replace("\n", "<br>")).append("</p>");
                    paragraph.setLength(0);
                }
                final boolean nextOrdered = ol.matches();
                if (listItems == null || ordered != nextOrdered) {
                    if (listItems != null) {
                        appendChatList(out, listItems, ordered);
                    }
                    listItems = new ArrayList<>();
                    ordered = nextOrdered;
                }
                listItems.add(ul.matches() ? ul.group(1) : ol.group(1));
                continue;
            }

            if (listItems != null) {
                appendChatList(out, listItems, ordered);
                listItems = null;
            }

            if (line.isBlank()) {
                if (paragraph.length() > 0) {
                    out.append("<p>").append(paragraph.toString().replace("\n", "<br>")).append("</p>");
                    paragraph.setLength(0);
                }
                continue;
            }

            if (line.startsWith("<h") && line.contains("class=\"chat-md-h\"")) {
                if (paragraph.length() > 0) {
                    out.append("<p>").append(paragraph.toString().replace("\n", "<br>")).append("</p>");
                    paragraph.setLength(0);
                }
                out.append(line);
                continue;
            }

            if (paragraph.length() > 0) paragraph.append("\n");
            paragraph.append(line);
        }

        if (listItems != null) {
            appendChatList(out, listItems, ordered);
        }
        if (paragraph.length() > 0) {
            out.append("<p>").append(paragraph.toString().replace("\n", "<br>")).append("</p>");
        }
        return out.length() == 0 ? "<p></p>" : out.toString();
    }

    private static void appendChatList(
            final StringBuilder out,
            final List<String> listItems,
            final boolean ordered
    ) {
        out.append(ordered ? "<ol class=\"chat-md-ol\">" : "<ul class=\"chat-md-ul\">");
        for (final String item : listItems) {
            out.append("<li>").append(item).append("</li>");
        }
        out.append(ordered ? "</ol>" : "</ul>");
    }


    /*
     * Rendering-time contract:
     * - Stored editor HTML may contain real TinyMCE tags such as p/table/span.
     * - Text written by the user as literal HTML must remain text.
     * - Custom inline markup may create wrapper tags, but the matched user text
     *   inside those wrappers must be escaped before reinsertion.
     */
    public static String markdown(final String htmlContent) {
        final Document document = Jsoup.parseBodyFragment(htmlContent);
        final Elements paragraphs = document.select("p");
        procNodes(paragraphs);
        final Elements lis = document.select("li");
        procNodes(lis);

        // 일반 큰따옴표로 묶인 부분을 하이라이트 색상으로 표시
        return document.body().html(); // 변경된 HTML 반환
    }

    /**
     * 텍스트 마크다운 처리 :: 메소드 분리
     *
     * @param elements Elements
     **/
    public static void procNodes(final Elements elements) {
        for (final Element elmt : elements) {
            // <pre> 태그는 처리하지 않음
            if (elmt.tagName().equalsIgnoreCase("pre")) continue;

            // <li>&nbsp;- 형태의 태그에 상하 간격 부여
            if (elmt.tagName().equalsIgnoreCase("li")) {
                String html = elmt.html();
                if (html.trim().startsWith("&nbsp;-")) elmt.addClass("my-2");
            }

            procChildNodes(elmt);
        }
    }

    /**
     * 주어진 요소 하위의 텍스트 노드를 재귀 순회하며 커스텀 markdown 치환을 적용한다.
     * direct child만 순회하면 span/strong 등 inline 태그 내부 텍스트가 누락되므로
     * 하위 노드까지 내려가되, pre 내부 텍스트는 기존 계약대로 제외한다.
     *
     * @param parent 순회 시작 요소
     */
    private static void procChildNodes(final Node parent) {
        final List<Node> children = new ArrayList<>(parent.childNodes());
        for (final Node child : children) {
            if (child instanceof TextNode textNode) {
                final String text = textNode.getWholeText();
                final String processedText = procText(text);
                if (text.equals(processedText)) continue;
                textNode.before(processedText);
                textNode.remove();
                continue;
            }

            if (child instanceof Element childElement) {
                if (childElement.tagName().equalsIgnoreCase("pre")) continue;
                procChildNodes(childElement);
            }
        }
    }

    /**
     * 텍스트 마크다운 처리 :: 메소드 분리
     *
     * @param text String
     * @return String
     **/
    /*
     * Do not decide safety by tag name. Text from the stored content is escaped
     * as text; only HTML generated by this renderer survives via placeholders.
     */
    public static String procText(final String text) {
        if (text == null) return null;
        final int MAX_GROUP_LENGTH = 3000;
        return procTextWithGeneratedPlaceholders(text, MAX_GROUP_LENGTH);
    }

    /**
     * 텍스트에디터 컨텐츠 저장 전 정규화
     * @param originalText String
     * @return String
     **/
    /*
     * Save-time contract:
     * - Preserve valid TinyMCE HTML structures.
     * - Preserve escaped literal HTML text such as "&lt;table&gt;" as text.
     * - Never call unescapeHtml4() on the full content string. It cannot tell
     *   real editor markup from user-authored literal markup and can turn text
     *   into active/broken HTML during save.
     */
    public static String normalize(final String originalText) {
        if (StringUtils.isEmpty(originalText)) return null;

        final String replacedText = originalText
                .replace("‘", "'")
                .replace("’", "'")
                .replace("“", "\"")
                .replace("”", "\"")
                .replace("…", "...");

        final Document doc = Jsoup.parseBodyFragment(replacedText);
        for (final Element el : doc.getAllElements()) {
            if (el.tagName().equalsIgnoreCase("script")) continue;
            if (el.tagName().equalsIgnoreCase("style")) continue;

            for (final Node child : el.childNodes()) {
                if (child instanceof TextNode textNode) {
                    final String originalTextNode = textNode.getWholeText();
                    final String replacedTextNode = originalTextNode.replaceAll("(?m)^->(?=[ \\u00A0])", "→").replaceAll("(?<=[ \\u00A0])->(?=[ \\u00A0])", "→");
                    textNode.text(replacedTextNode);
                }
            }
        }

        /*
         * BEFORE: pasted or editor-generated paragraphs stored as one <p> with
         * direct <br> separators rendered without legacy paragraph spacing.
         * AFTER: direct <br> separators split that paragraph into separate <p>
         * nodes so registered editor content keeps the legacy paragraph unit.
         */
        final int splitParagraphCount = splitParagraphsByDirectLineBreak(doc);
        if (splitParagraphCount > 0) log.debug("MarkdownUtils.normalize split paragraphs by direct br. count={}", splitParagraphCount);

        return doc.body().html();
    }

    /**
     * 단일 문단 내부의 직접 자식 br 기준 문단 분리
     *
     * @param doc Document
     * @return int 분리된 문단 수
     */
    private static int splitParagraphsByDirectLineBreak(final Document doc) {
        int splitCount = 0;
        final List<Element> paragraphs = new ArrayList<>(doc.select("p"));

        for (final Element paragraph : paragraphs) {
            final List<List<Node>> segments = splitChildNodesByDirectBr(paragraph);
            if (segments.size() <= 1) continue;

            final List<List<Node>> meaningfulSegments = new ArrayList<>();
            for (final List<Node> segment : segments) {
                if (hasMeaningfulContent(segment)) meaningfulSegments.add(segment);
            }
            if (meaningfulSegments.size() <= 1) continue;

            final Element firstParagraph = createParagraphWithNodes(paragraph, meaningfulSegments.get(0));
            paragraph.replaceWith(firstParagraph);

            Element cursor = firstParagraph;
            for (int i = 1; i < meaningfulSegments.size(); i++) {
                final Element nextParagraph = createParagraphWithNodes(paragraph, meaningfulSegments.get(i));
                cursor.after(nextParagraph);
                cursor = nextParagraph;
            }
            splitCount += meaningfulSegments.size() - 1;
        }

        return splitCount;
    }

    /**
     * 직접 자식 br을 기준으로 자식 노드 목록 분할
     *
     * @param paragraph Element
     * @return List&lt;List&lt;Node&gt;&gt;
     */
    private static List<List<Node>> splitChildNodesByDirectBr(final Element paragraph) {
        final List<List<Node>> segments = new ArrayList<>();
        List<Node> currentSegment = new ArrayList<>();

        for (final Node child : paragraph.childNodes()) {
            if (child instanceof Element childElement && childElement.tagName().equalsIgnoreCase("br")) {
                segments.add(currentSegment);
                currentSegment = new ArrayList<>();
                continue;
            }
            currentSegment.add(child.clone());
        }
        segments.add(currentSegment);

        return segments;
    }

    /**
     * 원본 문단 속성을 보존한 새 문단 생성
     *
     * @param paragraph Element
     * @param nodes List&lt;Node&gt;
     * @return Element
     */
    private static Element createParagraphWithNodes(final Element paragraph, final List<Node> nodes) {
        final Element newParagraph = paragraph.clone();
        newParagraph.empty();
        for (final Node node : nodes) {
            newParagraph.appendChild(node);
        }
        return newParagraph;
    }

    /**
     * 공백만 남은 br 분리 조각 제외
     *
     * @param nodes List&lt;Node&gt;
     * @return boolean
     */
    private static boolean hasMeaningfulContent(final List<Node> nodes) {
        for (final Node node : nodes) {
            if (node instanceof TextNode textNode) {
                if (!textNode.getWholeText().replace('\u00A0', ' ').trim().isEmpty()) return true;
                continue;
            }
            if (node instanceof Element element && element.tagName().equalsIgnoreCase("br")) continue;
            return true;
        }

        return false;
    }
}
