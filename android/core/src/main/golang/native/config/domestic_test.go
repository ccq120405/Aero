package config

import (
	"strings"
	"testing"

	"github.com/metacubex/mihomo/config"
	"github.com/metacubex/mihomo/tunnel"
)

func TestDomesticRulesUseTheMainSelector(t *testing.T) {
	cfg := &config.RawConfig{
		Mode: tunnel.Rule,
		Rule: []string{"MATCH,DIRECT"},
		ProxyGroup: []map[string]any{
			{"name": "广告拦截", "type": "select", "proxies": []any{"REJECT", "DIRECT"}},
			{"name": "节点选择", "type": "select", "proxies": []any{"香港", "日本", "新加坡", "DIRECT"}},
			{"name": "香港", "type": "url-test", "proxies": []any{"东京 1", "香港 1"}},
		},
	}

	if err := patchDomesticRules(cfg, ""); err != nil {
		t.Fatal(err)
	}

	if cfg.Mode != tunnel.Rule {
		t.Fatalf("mode = %s", cfg.Mode)
	}
	if cfg.Rule[0] != "GEOIP,private,DIRECT,no-resolve" {
		t.Fatalf("first rule = %s", cfg.Rule[0])
	}
	joined := strings.Join(cfg.Rule, "\n")
	for _, want := range []string{
		"DOMAIN-SUFFIX,douyin.com,DIRECT",
		"DOMAIN-SUFFIX,qq.com,DIRECT",
		"DOMAIN-SUFFIX,taobao.com,DIRECT",
		"PROCESS-NAME,WeChat.exe,DIRECT",
		"GEOSITE,cn,DIRECT",
		"GEOIP,CN,DIRECT",
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing %s", want)
		}
	}
	if cfg.Rule[len(cfg.Rule)-1] != "MATCH,节点选择" {
		t.Fatalf("last rule = %s", cfg.Rule[len(cfg.Rule)-1])
	}
	if strings.Contains(joined, "MATCH,DIRECT") {
		t.Fatal("direct catch-all remained")
	}
}

func TestDomesticRulesLeaveGlobalModeValueAlone(t *testing.T) {
	cfg := &config.RawConfig{Mode: tunnel.Global}
	if err := patchDomesticRules(cfg, ""); err != nil {
		t.Fatal(err)
	}
	if cfg.Mode != tunnel.Global {
		t.Fatalf("mode = %s", cfg.Mode)
	}
	if cfg.Rule[len(cfg.Rule)-1] != "MATCH,GLOBAL" {
		t.Fatalf("last rule = %s", cfg.Rule[len(cfg.Rule)-1])
	}
}
