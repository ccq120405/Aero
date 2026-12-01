package config

import (
	"fmt"
	"strings"

	"github.com/metacubex/mihomo/config"
)

// Domestic software stays direct in rule mode. GEOSITE,cn covers the rest of the
// common Chinese services. Global mode never consults rules.
var domainSuffixes = []string{
	"douyin.com",
	"douyinvod.com",
	"douyinpic.com",
	"iesdouyin.com",
	"amemv.com",
	"snssdk.com",
	"pstatp.com",
	"byteimg.com",
	"toutiao.com",
	"ixigua.com",
	"huoshan.com",
	"jinritemai.com",
	"douyinec.com",
	"kuaishou.com",
	"gifshow.com",
	"yximgs.com",
	"ksapisrv.com",
	"xiaohongshu.com",
	"xhscdn.com",
	"qq.com",
	"wechat.com",
	"weixin.com",
	"weixinbridge.com",
	"qpic.cn",
	"qlogo.cn",
	"myqcloud.com",
	"tencent.com",
	"gtimg.com",
	"gtimg.cn",
	"idqqimg.com",
	"weibo.com",
	"weibo.cn",
	"sina.com.cn",
	"sinaimg.cn",
	"sinajs.cn",
	"immomo.com",
	"momocdn.com",
	"taobao.com",
	"tmall.com",
	"alicdn.com",
	"alibaba.com",
	"alipay.com",
	"alipayobjects.com",
	"mmstat.com",
	"baidu.com",
	"bdstatic.com",
	"bilibili.com",
	"hdslb.com",
	"163.com",
	"126.net",
	"netease.com",
	"jd.com",
	"360buyimg.com",
	"meituan.com",
	"dianping.com",
	"pinduoduo.com",
	"yangkeduo.com",
	"dingtalk.com",
	"zhihu.com",
	"iqiyi.com",
	"youku.com",
	"xiaomi.com",
	"mi.com",
	"huawei.com",
	"ctrip.com",
	"12306.cn",
	"aliyun.com",
	"sohu.com",
	"douyu.com",
	"huya.com",
}

var processNames = []string{
	"WeChat.exe",
	"Weixin.exe",
	"WeChatAppEx.exe",
	"QQ.exe",
	"QQEX.exe",
	"Tim.exe",
	"Weibo.exe",
	"douyin.exe",
	"kuaishou.exe",
	"xiaohongshu.exe",
	"AliWorkbench.exe",
	"QQLive.exe",
	"Momo.exe",
	"doudian.exe",
	"Feige.exe",
	"DingTalk.exe",
	"BaiduNetdisk.exe",
	"pinduoduo.exe",
	"WeChat",
	"QQ",
	"DingTalk",
	"QQLive",
}

func patchDomesticRules(cfg *config.RawConfig, _ string) error {
	policy := mainPolicy(cfg.ProxyGroup)
	rules := make([]string, 0, 8+len(processNames)+len(domainSuffixes))
	rules = append(rules, "GEOIP,private,DIRECT,no-resolve")
	for _, name := range processNames {
		rules = append(rules, fmt.Sprintf("PROCESS-NAME,%s,DIRECT", name))
	}
	for _, suffix := range domainSuffixes {
		rules = append(rules, fmt.Sprintf("DOMAIN-SUFFIX,%s,DIRECT", suffix))
	}
	rules = append(rules,
		"GEOSITE,cn,DIRECT",
		"GEOIP,CN,DIRECT",
		fmt.Sprintf("MATCH,%s", policy),
	)
	cfg.Rule = rules
	return nil
}

type domesticGroup struct {
	name      string
	kind      string
	proxies   []string
	providers int
}

func mainPolicy(groups []map[string]any) string {
	parsed := make([]domesticGroup, 0, len(groups))
	names := map[string]struct{}{}
	for _, item := range groups {
		group, ok := readDomesticGroup(item)
		if !ok {
			continue
		}
		names[group.name] = struct{}{}
		parsed = append(parsed, group)
	}
	bestRank := 9
	bestScore := -1
	bestName := ""
	for _, group := range parsed {
		rank := groupRank(group.kind)
		if rank == 9 || !group.usable(names) {
			continue
		}
		score := len(group.proxies) + group.providers*8
		if bestName == "" || rank < bestRank || (rank == bestRank && score > bestScore) {
			bestRank = rank
			bestScore = score
			bestName = group.name
		}
	}
	if bestName == "" {
		return "GLOBAL"
	}
	return bestName
}

func (group domesticGroup) usable(names map[string]struct{}) bool {
	if group.providers > 0 {
		return true
	}
	for _, name := range group.proxies {
		if _, ok := names[name]; ok || isRealNode(name) {
			return true
		}
	}
	return false
}

func readDomesticGroup(item map[string]any) (domesticGroup, bool) {
	name := strings.TrimSpace(asString(item["name"]))
	if name == "" || isReservedName(name) {
		return domesticGroup{}, false
	}
	return domesticGroup{
		name:      name,
		kind:      strings.ToLower(strings.TrimSpace(asString(item["type"]))),
		proxies:   asStrings(item["proxies"]),
		providers: len(asStrings(item["use"])),
	}, true
}

func groupRank(kind string) int {
	switch kind {
	case "select", "selector":
		return 0
	case "url-test", "urltest", "fallback", "load-balance", "loadbalance":
		return 1
	default:
		return 9
	}
}

func isReservedName(name string) bool {
	switch strings.ToLower(name) {
	case "global", "direct", "reject", "reject-drop", "pass", "pass-rule", "compatible", "全局", "直连", "拒绝":
		return true
	}
	return isInfoNode(name)
}

func isRealNode(name string) bool {
	return !isReservedName(name)
}

func isInfoNode(name string) bool {
	markers := []string{"账户", "剩余流量", "套餐到期", "到期时间", "官网", "客服", "流量:", "流量：", "到期:", "到期："}
	for _, marker := range markers {
		if strings.Contains(name, marker) {
			return true
		}
	}
	return false
}

func asString(value any) string {
	text, _ := value.(string)
	return text
}

func asStrings(value any) []string {
	switch items := value.(type) {
	case []string:
		return items
	case []any:
		names := make([]string, 0, len(items))
		for _, item := range items {
			if text, ok := item.(string); ok {
				text = strings.TrimSpace(text)
				if text != "" {
					names = append(names, text)
				}
			}
		}
		return names
	default:
		return nil
	}
}
