Feature: 测试重建僵尸大陆 v1.1
  作为一个玩家
  我想测试游戏 v1.1 的核心界面
  以验证关键要素是否正常加载

  Scenario: 检查 v1.1 页面顶部核心数据
    Given I am on the local game v1.1 page
    When the page loads completely
    Then the top bar should show: "第 1 天、食物 20/50、心情 70、幸存者 3/6、占领 4/64、研究产出 0"
    And the left panel should list survivors
    And the right panel should show an 8×8 town map grid

  Scenario: 测试核心交互按钮
    Given I am on the local game v1.1 page
    When I click the next day button
    Then the page should not have critical JS errors